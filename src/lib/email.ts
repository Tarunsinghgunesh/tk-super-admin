import crypto from "crypto";

export type MailChannelCategory = "alerts" | "billing" | "general";

export interface SendMailOptions {
  to: string | string[];
  subject: string;
  html?: string;
  text: string;
  category?: MailChannelCategory;
  replyTo?: string;
  attachments?: Array<{ filename: string; content: string }>;
}

export interface SendMailResult {
  ok: boolean;
  id?: string | null;
  skipped?: boolean;
  error?: string;
}

export function resolveFromHeader(category: MailChannelCategory = "general"): {
  from: string;
  replyTo: string;
} {
  if (category === "billing") {
    return {
      from:
        process.env.EMAIL_FROM?.trim() ||
        "TK Web Solutions Billing <billing@tkwebsolutions.in>",
      replyTo: process.env.EMAIL_REPLY_TO?.trim() || "billing@tkwebsolutions.in",
    };
  }
  if (category === "alerts") {
    return {
      from:
        process.env.EMAIL_ALERTS_FROM?.trim() ||
        "TK Vault Alerts <alerts@tkwebsolutions.in>",
      replyTo: process.env.EMAIL_REPLY_TO?.trim() || "hello@tkwebsolutions.in",
    };
  }
  return {
    from:
      process.env.RESEND_FROM_EMAIL?.trim() ||
      process.env.EMAIL_ALERTS_FROM?.trim() ||
      "TK Web Solutions <hello@tkwebsolutions.in>",
    replyTo: process.env.EMAIL_REPLY_TO?.trim() || "hello@tkwebsolutions.in",
  };
}

/**
 * Sends transactional email via Resend with standardized SPF/DKIM-aligned From,
 * Reply-To, Entity-Ref header, and mandatory plain-text body for anti-spam deliverability.
 */
export async function sendResendTransactionalEmail(
  opts: SendMailOptions
): Promise<SendMailResult> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (!resendKey) {
    return {
      ok: false,
      skipped: true,
      error: "RESEND_API_KEY is not configured.",
    };
  }

  const defaults = resolveFromHeader(opts.category || "general");
  const recipients = Array.isArray(opts.to) ? opts.to : [opts.to];
  const cleanRecipients = recipients.map((r) => r.trim().toLowerCase()).filter(Boolean);
  if (cleanRecipients.length === 0) {
    return { ok: false, error: "No valid recipients provided." };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: defaults.from,
        to: cleanRecipients,
        reply_to: opts.replyTo || defaults.replyTo,
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
        headers: {
          "X-Entity-Ref-ID": crypto.randomUUID(),
        },
        ...(opts.attachments && opts.attachments.length > 0
          ? { attachments: opts.attachments }
          : {}),
      }),
    });

    const raw = await res.text();
    let json: { id?: string; message?: string } = {};
    try {
      json = raw ? (JSON.parse(raw) as { id?: string; message?: string }) : {};
    } catch {
      json = { message: raw };
    }

    if (!res.ok) {
      return {
        ok: false,
        error: `Resend rejected (${res.status}): ${json.message || "Verify domain DNS or API key"}`,
      };
    }

    return { ok: true, id: json.id || null };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error dispatching email.",
    };
  }
}
