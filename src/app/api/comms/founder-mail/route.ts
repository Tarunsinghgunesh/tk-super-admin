import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { loadVaultSnapshot } from "@/lib/db";

/**
 * Founder Mail Inbox strictly for Tarun Singh (Super Admin) — founder@tkwebsolutions.in.
 * Reads ONLY live inbound mail tagged for founder@tkwebsolutions.in (zero fake emails).
 */
export async function GET() {
  try {
    const auth = await requireVaultRoles(
      ["super_admin"],
      "reading founder@tkwebsolutions.in mailbox"
    );
    if (!auth.ok) return auth.response;

    const db = await loadVaultSnapshot();
    const webhookConfigured = Boolean(
      process.env.INBOX_WEBHOOK_SECRET?.trim() ||
        process.env.FOUNDER_MAIL_WEBHOOK_SECRET?.trim() ||
        process.env.RESEND_INBOUND_WEBHOOK_SECRET?.trim()
    );

    const founderMessages = (db.inbox_messages || []).filter(
      (m) =>
        (m.recipient_mailbox || "").trim().toLowerCase() === "founder@tkwebsolutions.in"
    );

    return NextResponse.json({
      ok: true,
      mailbox: "founder@tkwebsolutions.in",
      configured: webhookConfigured,
      resendReady: Boolean(process.env.RESEND_API_KEY?.trim()),
      messages: founderMessages,
      webhookPath: "/api/webhooks/inbox",
    });
  } catch (err) {
    console.error("[FOUNDER_MAIL_GET_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load Founder Mail." },
      { status: 500 }
    );
  }
}
