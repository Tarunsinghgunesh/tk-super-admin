import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import {
  buildFounderSealMeta,
  buildSessionAuditId,
  recordCommunicationLog,
} from "@/lib/commsOutbox";
import { loadVaultSnapshot, recordAuditLog } from "@/lib/db";
import { sendResendTransactionalEmail } from "@/lib/email";
import { normalizeIndianWhatsAppPhone } from "@/lib/messaging";
import { loadServerPdfAssets } from "@/lib/pdfAssetsServer";
import { generateNoticeSummaryPdf } from "@/lib/pdfGenerator";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import { normalizeDateToIso, sanitizeText } from "@/lib/sanitize";
import { createBroadcastSchema } from "@/lib/validation";
import { CommsChannel, CommunicationRecipient } from "@/types/vault";

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "manager", "account_manager"],
      "sending timetable & announcement broadcasts"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createBroadcastSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const validUntilIso = d.valid_until ? normalizeDateToIso(d.valid_until, 0, true) : null;
    const sealMeta = d.founder_seal
      ? buildFounderSealMeta(auth.session.name, validUntilIso)
      : null;

    const logId = crypto.randomUUID();
    const deepLink = `/comms?notice=${encodeURIComponent(logId)}`;
    const origin = new URL(req.url).origin;
    const db = await loadVaultSnapshot();
    const cleanSubject = sanitizeText(d.subject, 220);
    const cleanBody = sanitizeText(d.full_message, 6000);

    // Priority behavior: Urgent / High automatically include Push + Email when recipients allow
    const requestedChannels = new Set(d.channels);
    if (d.priority === "urgent" || d.priority === "high") {
      requestedChannels.add("push");
    }

    const wantEmail = requestedChannels.has("email");
    const wantPush = requestedChannels.has("push");
    const wantWa = requestedChannels.has("whatsapp");

    const channelValue: CommsChannel =
      requestedChannels.size > 1
        ? "multi"
        : wantEmail
          ? "email"
          : wantWa
            ? "whatsapp"
            : "push";

    let attachmentFilename: string | null = null;
    let pdfBase64: string | null = null;
    if (d.attach_pdf) {
      const assets = await loadServerPdfAssets();
      const pdfBytes = await generateNoticeSummaryPdf(
        {
          referenceNo: `TK-${d.category.toUpperCase()}-${logId.slice(0, 6).toUpperCase()}`,
          category: d.category,
          priority: d.priority,
          audience: d.audience,
          subject: cleanSubject,
          body: cleanBody,
          senderName: `${auth.session.name} (${auth.session.designation})`,
          recipientSummary: d.recipients.map((r) => r.name).join(", "),
          validUntil: validUntilIso,
          founderSeal: d.founder_seal,
          sealId: sealMeta?.seal_id,
        },
        db.settings,
        assets
      );
      attachmentFilename = `TK-${d.category.toUpperCase()}-${logId.slice(0, 6).toUpperCase()}.pdf`;
      pdfBase64 = Buffer.from(pdfBytes).toString("base64");
    }

    const emailRecipients = d.recipients
      .map((r) => r.email?.trim())
      .filter((e): e is string => Boolean(e));

    let emailSentOk = false;
    let emailRef: string | null = null;
    let emailError: string | undefined;

    if (wantEmail && emailRecipients.length > 0) {
      const sealFooterHtml = sealMeta
        ? `<div style="margin-top:16px;padding:12px 14px;border:1px dashed #8B1E3F;border-radius:10px;background:#FFF1F3;font-size:12px;">
            <strong style="color:#6E142C;">Founder Seal &amp; Signature</strong><br/>
            <span>Signed by <strong>${escapeHtml(sealMeta.signed_by)}</strong> (${escapeHtml(sealMeta.designation)})</span><br/>
            <span style="font-family:monospace;color:#8B1E3F;">Seal ID: ${escapeHtml(sealMeta.seal_id)}</span>
          </div>`
        : "";

      const sealText = sealMeta
        ? `\n\n-- Founder Seal & Signature --\n${sealMeta.signed_by} (${sealMeta.designation})\nSeal ID: ${sealMeta.seal_id}`
        : "";

      const plainText = [
        `[${d.category.toUpperCase()} • Priority: ${d.priority.toUpperCase()}]`,
        cleanSubject,
        validUntilIso ? `Valid Until: ${validUntilIso}` : "",
        ``,
        cleanBody,
        sealText,
        ``,
        `Open in Vault: ${origin}${deepLink}`,
        `— ${auth.session.name}, TK Web Solutions`,
      ]
        .filter((l) => l !== "")
        .join("\n");

      const html = `
      <div style="font-family:Segoe UI,Arial,sans-serif;max-width:620px;margin:0 auto;border:1px solid #F3C6D0;border-radius:16px;overflow:hidden;background:#FFFFFF;color:#1F171A;">
        <div style="background:linear-gradient(135deg,#8B1E3F,#6E142C);color:#FFFFFF;padding:20px 24px;">
          <p style="margin:0;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#FDE2E7;">
            TK Web Solutions • ${escapeHtml(d.category.toUpperCase())} (${escapeHtml(d.priority.toUpperCase())})
          </p>
          <h2 style="margin:6px 0 0;font-size:18px;">${escapeHtml(cleanSubject)}</h2>
        </div>
        <div style="padding:22px 24px;font-size:14px;line-height:1.65;">
          ${validUntilIso ? `<p style="margin:0 0 12px;font-size:12px;color:#8B1E3F;font-weight:700;">Valid Until: ${escapeHtml(validUntilIso)}</p>` : ""}
          <div style="white-space:pre-line;color:#1F171A;">${escapeHtml(cleanBody)}</div>
          ${sealFooterHtml}
          <div style="margin-top:18px;">
            <a href="${escapeHtml(`${origin}${deepLink}`)}" style="display:inline-block;background:#8B1E3F;color:#FFFFFF;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px;font-size:12px;">
              Open Full Notice in Vault →
            </a>
          </div>
        </div>
        <div style="background:#6E142C;color:#FDE2E7;padding:10px 24px;font-size:11px;text-align:center;">
          ${escapeHtml(db.settings.company_name)} • ${escapeHtml(db.settings.company_website)}
        </div>
      </div>`;

      const mailRes = await sendResendTransactionalEmail({
        to: emailRecipients,
        subject: `[TK ${d.category.toUpperCase()}${d.priority === "urgent" ? " • URGENT" : ""}] ${cleanSubject}`,
        html,
        text: plainText,
        category: d.audience === "client_shareable" ? "general" : "alerts",
        attachments:
          pdfBase64 && attachmentFilename
            ? [{ filename: attachmentFilename, content: pdfBase64 }]
            : undefined,
      });

      emailSentOk = mailRes.ok;
      emailRef = mailRes.id || null;
      emailError = mailRes.error;
    }

    let pushSent = 0;
    let pushTargeted = 0;
    if (wantPush && d.audience === "internal_team") {
      const targetNames = d.recipients.map((r) => r.name);
      const targetEmails = emailRecipients;
      const pushRes = await dispatchWebPushNotifications(db.push_subscriptions, {
        title: `${d.category.toUpperCase()}: ${cleanSubject}`,
        body: cleanBody.slice(0, 140),
        excerpt: cleanBody,
        priority: d.priority,
        category: d.category,
        sender: auth.session.name,
        deepLink,
        url: deepLink,
        logId,
        tag: `tk-broadcast-${logId}`,
        targetMemberNames: targetNames,
        targetEmails,
        includeUntagged: d.priority === "urgent",
      });
      pushSent = pushRes.sent;
      pushTargeted = pushRes.targeted;
    }

    const waSealLine = sealMeta
      ? `\n\n_Sealed & Authorized by ${sealMeta.signed_by} (${sealMeta.seal_id})_`
      : "";
    const waText = [
      `*TK Web Solutions — ${d.category.toUpperCase()}*`,
      `*${cleanSubject}*`,
      validUntilIso ? `_Valid Until: ${validUntilIso}_` : "",
      ``,
      cleanBody,
      waSealLine,
    ]
      .filter((l) => l !== "")
      .join("\n");

    const waUrls = wantWa
      ? d.recipients
          .filter((r) => Boolean(r.phone))
          .map((r) => {
            const digits = normalizeIndianWhatsAppPhone(r.phone);
            return digits
              ? {
                  name: r.name,
                  phone: r.phone || "",
                  url: `https://wa.me/${digits}?text=${encodeURIComponent(waText)}`,
                }
              : null;
          })
          .filter((x): x is { name: string; phone: string; url: string } => Boolean(x))
      : [];

    const recipientStatuses: CommunicationRecipient[] = d.recipients.map((r) => {
      const status =
        wantWa && !wantEmail && !wantPush
          ? "opened_external"
          : emailSentOk || pushSent > 0
            ? "sent"
            : wantEmail && emailError
              ? "failed"
              : "queued";
      return {
        name: r.name,
        role: r.role,
        email: r.email || null,
        phone: r.phone || null,
        status,
      };
    });

    const overallStatus =
      wantWa && !wantEmail && !wantPush
        ? "opened_external"
        : emailSentOk || pushSent > 0
          ? "sent"
          : wantEmail && emailError
            ? "failed"
            : "queued";

    const log = await recordCommunicationLog({
      id: logId,
      sender_name: auth.session.name,
      sender_role: auth.session.role,
      sender_email: auth.session.email,
      sender_session_id: buildSessionAuditId(auth.session),
      recipients: recipientStatuses,
      channel: channelValue,
      category: d.category,
      priority: d.priority,
      audience: d.audience,
      subject: cleanSubject,
      full_message: cleanBody,
      attachment_filename: attachmentFilename,
      founder_seal: d.founder_seal,
      founder_seal_meta: sealMeta,
      valid_until: validUntilIso,
      delivery_status: overallStatus,
      provider_ref: emailRef || (pushSent > 0 ? `push:${pushSent}/${pushTargeted}` : wantWa ? "wa.me" : null),
      deep_link: deepLink,
      source_type: "broadcast",
      source_id: logId,
    });

    await recordAuditLog({
      actor: auth.session.name,
      action: "COMMS_BROADCAST_DISPATCHED",
      target: `[${d.category.toUpperCase()}/${d.priority.toUpperCase()}] ${cleanSubject}`,
      new_value: `${log.recipient_summary} | Status=${overallStatus} | Mail=${emailSentOk} | Push=${pushSent}`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json(
      {
        ok: true,
        log,
        delivery: {
          emailSentOk,
          emailError,
          pushSent,
          pushTargeted,
          waUrls,
          waText,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[COMMS_BROADCAST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to dispatch broadcast." },
      { status: 500 }
    );
  }
}
