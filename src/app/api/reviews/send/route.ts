import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { buildSessionAuditId, recordCommunicationLog } from "@/lib/commsOutbox";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import {
  buildServiceReviewCopy,
  DEFAULT_GOOGLE_REVIEW_URL,
  normalizeIndianWhatsAppPhone,
} from "@/lib/messaging";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail, sanitizeText } from "@/lib/sanitize";
import { ReviewRequestRecord } from "@/types/vault";

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "manager", "account_manager"],
      "sending service-aware Google Review requests"
    );
    if (!auth.ok) return auth.response;

    const reviewUrl = (
      process.env.GOOGLE_REVIEW_URL ||
      process.env.NEXT_PUBLIC_GOOGLE_REVIEW_URL ||
      DEFAULT_GOOGLE_REVIEW_URL
    ).trim();

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const raw = body as Record<string, unknown>;
    const clientName = sanitizeText(String(raw.client_name || ""), 120);
    const contactTarget = sanitizeText(String(raw.contact_target || ""), 150);
    const channel = raw.channel === "email" ? "email" : "whatsapp";
    const serviceTag = sanitizeText(String(raw.service_tag || "WebCraft"), 80) || "WebCraft";
    const sourceType =
      raw.source_type === "inbox" ||
      raw.source_type === "invoice" ||
      raw.source_type === "client"
        ? raw.source_type
        : "manual";
    const sourceId = raw.source_id ? sanitizeText(String(raw.source_id), 100) : null;
    const clientTable =
      raw.client_table === "webcraft_clients" ||
      raw.client_table === "brandboost_clients" ||
      raw.client_table === "properties"
        ? raw.client_table
        : null;

    if (!clientName || !contactTarget) {
      return NextResponse.json(
        { error: "Client name and WhatsApp/Email target are required." },
        { status: 400 }
      );
    }

    const copy = buildServiceReviewCopy(clientName, serviceTag, reviewUrl);
    let waUrl: string | null = null;

    if (channel === "whatsapp") {
      const waDigits = normalizeIndianWhatsAppPhone(contactTarget);
      if (!waDigits || waDigits.length < 10) {
        return NextResponse.json(
          { error: "Please provide a valid 10-digit WhatsApp number." },
          { status: 400 }
        );
      }
      waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(copy.whatsappText)}`;
    } else {
      const toEmail = sanitizeEmail(contactTarget);
      if (!toEmail || !toEmail.includes("@")) {
        return NextResponse.json(
          { error: "Please provide a valid client email address." },
          { status: 400 }
        );
      }
      const resendKey = process.env.RESEND_API_KEY?.trim();
      const fromEmail =
        process.env.RESEND_FROM_EMAIL?.trim() || "TK Web Solutions <hello@tkwebsolutions.in>";

      if (!resendKey) {
        return NextResponse.json(
          { error: "RESEND_API_KEY is missing in environment for email review dispatch." },
          { status: 500 }
        );
      }

      const escapeHtml = (v: string) =>
        v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

      const htmlBody = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #F3C6D0;border-radius:16px;overflow:hidden;background:#ffffff;color:#1F171A;">
        <div style="background:linear-gradient(90deg,#8B1E3F,#6E142C);color:#ffffff;padding:22px 26px;">
          <p style="margin:0;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#FDE2E7;">TK Web Solutions • Client Feedback</p>
          <h2 style="margin:6px 0 0;font-size:20px;">Share Your Experience with ${escapeHtml(serviceTag)}</h2>
        </div>
        <div style="padding:24px 26px;font-size:14px;line-height:1.65;">
          <p style="white-space:pre-line;margin:0 0 20px;">${escapeHtml(copy.emailBody)}</p>
          <a href="${escapeHtml(reviewUrl)}" style="display:inline-block;background:#8B1E3F;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:12px;">
            Leave a Google Review →
          </a>
        </div>
      </div>`;

      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          reply_to: "hello@tkwebsolutions.in",
          subject: copy.emailSubject,
          html: htmlBody,
          text: copy.emailBody,
        }),
      });

      if (!resendRes.ok) {
        const errText = await resendRes.text().catch(() => "");
        return NextResponse.json(
          { error: `Resend rejected email (${resendRes.status}): ${errText.slice(0, 180)}` },
          { status: 502 }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const record: ReviewRequestRecord = {
      id: crypto.randomUUID(),
      client_name: clientName,
      contact_target: contactTarget,
      channel,
      service_tag: serviceTag,
      review_url: reviewUrl,
      source_type: sourceType,
      source_id: sourceId,
      sent_by: auth.session.name,
      sent_at: nowIso,
    };

    await mutateLocalOrSupabase(
      async (sb) => {
        await sb.from("review_requests").insert(record);
        if (sourceId && sourceType === "inbox") {
          await sb
            .from("inbox_messages")
            .update({
              google_review_sent_at: nowIso,
              review_service_tag: serviceTag,
              review_channel: channel,
            })
            .eq("id", sourceId);
        } else if (sourceId && sourceType === "invoice") {
          await sb
            .from("invoices")
            .update({
              google_review_sent_at: nowIso,
              review_service_tag: serviceTag,
              review_channel: channel,
            })
            .eq("id", sourceId);
        } else if (sourceId && sourceType === "client" && clientTable) {
          await sb
            .from(clientTable)
            .update({ google_review_sent_at: nowIso })
            .eq("id", sourceId);
        }
        return record;
      },
      (db) => {
        db.review_requests = [record, ...(db.review_requests || [])];
        if (sourceId && sourceType === "inbox") {
          const msg = db.inbox_messages.find((m) => m.id === sourceId);
          if (msg) {
            msg.google_review_sent_at = nowIso;
            msg.review_service_tag = serviceTag;
            msg.review_channel = channel;
          }
        } else if (sourceId && sourceType === "invoice") {
          const inv = db.invoices.find((i) => i.id === sourceId);
          if (inv) {
            inv.google_review_sent_at = nowIso;
            inv.review_service_tag = serviceTag;
            inv.review_channel = channel;
          }
        } else if (sourceId && sourceType === "client" && clientTable) {
          const targetList =
            clientTable === "webcraft_clients"
              ? db.webcraft_clients
              : clientTable === "brandboost_clients"
                ? db.brandboost_clients
                : db.properties;
          const rec = targetList.find((c) => c.id === sourceId);
          if (rec) rec.google_review_sent_at = nowIso;
        }
        return record;
      }
    );

    await recordCommunicationLog({
      sender_name: auth.session.name,
      sender_role: auth.session.role,
      sender_email: auth.session.email,
      sender_session_id: buildSessionAuditId(auth.session),
      recipients: [
        {
          name: clientName,
          email: channel === "email" ? contactTarget : null,
          phone: channel === "whatsapp" ? contactTarget : null,
          status: channel === "whatsapp" ? "opened_external" : "sent",
        },
      ],
      channel,
      category: "update",
      priority: "normal",
      audience: "client_shareable",
      subject: copy.emailSubject,
      full_message: channel === "whatsapp" ? copy.whatsappText : copy.emailBody,
      delivery_status: channel === "whatsapp" ? "opened_external" : "sent",
      provider_ref: channel === "whatsapp" ? "wa.me" : "resend",
      deep_link: "/inbox",
      source_type: "review",
      source_id: record.id,
      sent_at: nowIso,
    });

    await recordAuditLog({
      actor: auth.session.name,
      action: "GOOGLE_REVIEW_SENT",
      target: `${clientName} (${serviceTag})`,
      new_value: `${channel.toUpperCase()} -> ${contactTarget}`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, record, waUrl });
  } catch (err) {
    console.error("[REVIEW_SEND_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to dispatch review link." },
      { status: 500 }
    );
  }
}
