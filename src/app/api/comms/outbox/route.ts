import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import {
  buildSessionAuditId,
  filterCommunicationLogsForSession,
  formatIstEmailTimestamp,
  recordCommunicationLog,
  updateCommunicationLog,
} from "@/lib/commsOutbox";
import { loadVaultSnapshot, recordAuditLog } from "@/lib/db";
import { sendResendTransactionalEmail } from "@/lib/email";
import { buildNoticeEmailHtml, buildNoticeEmailText } from "@/lib/emailTemplates";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import { normalizeDateToIso, sanitizeText } from "@/lib/sanitize";
import { logExternalOutboxSchema, retryOutboxSchema } from "@/lib/validation";
import { CommunicationLog } from "@/types/vault";

export async function GET(req: Request) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    const db = await loadVaultSnapshot();
    const scoped = filterCommunicationLogsForSession(
      db.communication_logs || [],
      auth.session
    );

    const { searchParams } = new URL(req.url);
    const sender = (searchParams.get("sender") || "").trim().toLowerCase();
    const recipient = (searchParams.get("recipient") || "").trim().toLowerCase();
    const channel = (searchParams.get("channel") || "all").trim().toLowerCase();
    const category = (searchParams.get("category") || "all").trim().toLowerCase();
    const priority = (searchParams.get("priority") || "all").trim().toLowerCase();
    const status = (searchParams.get("status") || "all").trim().toLowerCase();
    const from = (searchParams.get("from") || "").trim();
    const to = (searchParams.get("to") || "").trim();
    const q = (searchParams.get("q") || "").trim().toLowerCase();

    const filtered = scoped.filter((log) => {
      if (sender && !log.sender_name.toLowerCase().includes(sender) && !log.sender_email.toLowerCase().includes(sender)) {
        return false;
      }
      if (recipient && !log.recipient_summary.toLowerCase().includes(recipient)) {
        return false;
      }
      if (channel !== "all" && log.channel !== channel) return false;
      if (category !== "all" && log.category !== category) return false;
      if (priority !== "all" && log.priority !== priority) return false;
      if (status !== "all" && log.delivery_status !== status) return false;
      const day = log.created_at.slice(0, 10);
      if (from && day < from) return false;
      if (to && day > to) return false;
      if (q) {
        const hay = `${log.subject} ${log.full_message} ${log.sender_name} ${log.recipient_summary} ${log.provider_ref || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return NextResponse.json({ ok: true, logs: filtered });
  } catch (err) {
    console.error("[OUTBOX_GET_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load communication logs." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = logExternalOutboxSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    const log = await recordCommunicationLog({
      id: crypto.randomUUID(),
      sender_name: auth.session.name,
      sender_role: auth.session.role,
      sender_email: auth.session.email,
      sender_session_id: buildSessionAuditId(auth.session),
      recipients: [
        {
          name: sanitizeText(d.recipient_name, 120),
          email: d.recipient_email || null,
          phone: d.recipient_phone || null,
          status: "opened_external",
        },
      ],
      channel: d.channel,
      category: d.category,
      priority: d.priority,
      audience: d.audience,
      subject: d.subject,
      full_message: d.full_message,
      attachment_filename: d.attachment_filename || null,
      founder_seal: d.founder_seal,
      valid_until: d.valid_until ? normalizeDateToIso(d.valid_until, 0, true) : null,
      delivery_status: "opened_external",
      provider_ref: d.channel === "whatsapp" ? "wa.me" : "external",
      deep_link: d.deep_link || "/comms",
      source_type: d.source_type || "external",
      source_id: d.source_id || null,
      sent_at: nowIso,
    });

    await recordAuditLog({
      actor: auth.session.name,
      action: "COMMS_EXTERNAL_LOGGED",
      target: `${d.channel.toUpperCase()} -> ${log.recipient_summary}`,
      new_value: log.subject,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, log }, { status: 201 });
  } catch (err) {
    console.error("[OUTBOX_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to log dispatch." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = retryOutboxSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const db = await loadVaultSnapshot();
    const scoped = filterCommunicationLogsForSession(
      db.communication_logs || [],
      auth.session
    );
    const existing = scoped.find((l) => l.id === parsed.data.id);
    if (!existing) {
      return NextResponse.json({ error: "Outbox log not found or not permitted." }, { status: 404 });
    }

    let emailCount = 0;
    let pushSent = 0;
    let lastProviderRef = existing.provider_ref || null;
    const emailTargets = (existing.recipients || [])
      .map((r) => r.email)
      .filter((e): e is string => Boolean(e));

    if ((existing.channel === "email" || existing.channel === "multi") && emailTargets.length > 0) {
      const origin = (new URL(req.url).origin || "https://vault.tkwebsolutions.in").replace(/\/$/, "");
      const deepLink = existing.deep_link || `/comms?notice=${encodeURIComponent(existing.id)}`;
      const retryPayload = {
        referenceNo: `TK-${existing.category.toUpperCase()}-${existing.id.slice(0, 6).toUpperCase()}`,
        category: existing.category,
        priority: existing.priority,
        audience: existing.audience,
        subject: existing.subject,
        body: existing.full_message,
        preparedBy: `${existing.sender_name} (${existing.sender_role})`,
        recipientSummary: existing.recipient_summary,
        dispatchedAtIst: formatIstEmailTimestamp(existing.sent_at || existing.created_at),
        validUntil: existing.valid_until,
        founderSeal: existing.founder_seal,
        sealMeta: existing.founder_seal_meta,
        ctaUrl: `${origin}${deepLink}`,
        ctaLabel: "Open Full Notice in Vault",
        attachmentFilename: existing.attachment_filename,
      };
      const mailRes = await sendResendTransactionalEmail({
        to: emailTargets,
        subject: existing.subject,
        text: buildNoticeEmailText(retryPayload, db.settings),
        html: buildNoticeEmailHtml(retryPayload, db.settings),
        category: existing.audience === "client_shareable" ? "general" : "alerts",
      });
      if (mailRes.ok) {
        emailCount = emailTargets.length;
        lastProviderRef = mailRes.id || "resend-retry";
      }
    }

    if (existing.channel === "push" || existing.channel === "multi") {
      const names = (existing.recipients || []).map((r) => r.name).filter(Boolean);
      const pushRes = await dispatchWebPushNotifications(db.push_subscriptions, {
        title: existing.subject,
        body: existing.message_preview,
        excerpt: existing.full_message,
        priority: existing.priority,
        category: existing.category,
        sender: existing.sender_name,
        deepLink: existing.deep_link || `/comms?notice=${encodeURIComponent(existing.id)}`,
        logId: existing.id,
        tag: `tk-retry-${existing.id}`,
        targetMemberNames: names.length > 0 ? names : undefined,
        targetEmails: emailTargets.length > 0 ? emailTargets : undefined,
      });
      pushSent = pushRes.sent;
    }

    const nowIso = new Date().toISOString();
    const succeeded = emailCount > 0 || pushSent > 0;
    const nextStatus: CommunicationLog["delivery_status"] = succeeded ? "sent" : "failed";

    const updated = await updateCommunicationLog(existing.id, {
      delivery_status: nextStatus,
      provider_ref: succeeded
        ? lastProviderRef || `push:${pushSent}`
        : existing.provider_ref || "retry-failed",
      sent_at: succeeded ? nowIso : existing.sent_at,
      recipients: (existing.recipients || []).map((r) => ({
        ...r,
        status: succeeded ? "sent" : "failed",
      })),
    });

    await recordAuditLog({
      actor: auth.session.name,
      action: "COMMS_DISPATCH_RETRIED",
      target: `${existing.subject} (${existing.id.slice(0, 8)})`,
      old_value: existing.delivery_status,
      new_value: `${nextStatus} (Mail=${emailCount}, Push=${pushSent})`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({
      ok: true,
      log: updated || existing,
      retried: { emailCount, pushSent, status: nextStatus },
    });
  } catch (err) {
    console.error("[OUTBOX_PATCH_RETRY_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Retry failed." },
      { status: 500 }
    );
  }
}
