import crypto from "crypto";
import { NextResponse } from "next/server";
import { constantTimeCompare, getFounderSession } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { inboxWebhookSchema } from "@/lib/validation";
import { InboxMessage } from "@/types/vault";

/**
 * Webhook ingestion route for Meta / Gmail / Apps Script / n8n / Website Leads.
 * Requires either an active founder session OR a valid x-tk-webhook-secret header
 * (when INBOX_WEBHOOK_SECRET is configured). Always rate-limited & sanitized.
 */
export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  const limit = checkSlidingWindowRateLimit(`webhook_inbox:${ip}`, 30, 15 * 60 * 1000, true);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const session = await getFounderSession();
  const configuredSecret = process.env.INBOX_WEBHOOK_SECRET?.trim();
  const providedSecret = req.headers.get("x-tk-webhook-secret")?.trim() || "";

  if (!session) {
    if (!configuredSecret || !providedSecret || !constantTimeCompare(providedSecret, configuredSecret)) {
      return NextResponse.json({ error: "Unauthorized webhook caller." }, { status: 401 });
    }
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = inboxWebhookSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (d.website_hp && d.website_hp.trim().length > 0) {
    return NextResponse.json({ error: "Blocked." }, { status: 403 });
  }

  const cleanBody = sanitizeText(d.body, 4000);
  const row: InboxMessage = {
    id: crypto.randomUUID(),
    channel: d.channel,
    sender_name: sanitizeText(d.sender_name, 120),
    sender_handle: sanitizeText(d.sender_handle, 160),
    subject: sanitizeText(d.subject, 200),
    preview: cleanBody.slice(0, 140),
    body: cleanBody,
    priority: d.priority,
    is_read: false,
    reply_notes: "",
    status: "open",
    recipient_mailbox: d.recipient_mailbox ? sanitizeText(d.recipient_mailbox, 254).toLowerCase() : null,
    created_at: new Date().toISOString(),
  };

  const created = await mutateLocalOrSupabase(
    async (sb) => {
      let { data, error } = await sb.from("inbox_messages").insert(row).select().single();
      if (error && /recipient_mailbox/i.test(error.message)) {
        const legacyRow = { ...row };
        delete legacyRow.recipient_mailbox;
        const retry = await sb.from("inbox_messages").insert(legacyRow).select().single();
        data = retry.data;
        error = retry.error;
      }
      if (error || !data) throw new Error(error?.message || "Insert failed");
      return data as InboxMessage;
    },
    (db) => {
      db.inbox_messages.unshift(row);
      return row;
    }
  );

  await recordAuditLog({
    actor: session ? session.name : `Webhook (${created.channel})`,
    action: "INBOX_LEAD_RECEIVED",
    target: `${created.sender_name} (${created.channel})`,
    new_value: created.subject,
    ip_address: ip,
  });

  const snapshot = await loadVaultSnapshot();
  await dispatchWebPushNotifications(snapshot.push_subscriptions, {
    title: `New ${created.channel.toUpperCase()} Message`,
    body: `${created.sender_name}: ${created.subject}`,
    excerpt: created.preview,
    priority: created.priority,
    category: "update",
    sender: created.sender_name,
    deepLink: created.recipient_mailbox === "founder@tkwebsolutions.in" ? "/comms?tab=founder-mail" : "/inbox",
    url: created.recipient_mailbox === "founder@tkwebsolutions.in" ? "/comms?tab=founder-mail" : "/inbox",
  });

  return NextResponse.json({ ok: true, message: created }, { status: 201 });
}
