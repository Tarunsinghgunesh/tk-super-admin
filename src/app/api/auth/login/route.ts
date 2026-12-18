import { NextResponse } from "next/server";
import {
  attachSessionCookie,
  createEmailOtpChallenge,
  createFounderSessionToken,
  isWhitelistedEmail,
  validateAuthEnvironment,
  verifyAdminPasscode,
  verifyEmailOtpChallenge,
} from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import {
  checkSlidingWindowRateLimit,
  clearRateLimit,
  getClientIp,
  recordFailedAttempt,
} from "@/lib/rateLimit";
import { sanitizeEmail } from "@/lib/sanitize";
import { loginSchema } from "@/lib/validation";

const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

async function safeAuditLog(entry: Parameters<typeof recordAuditLog>[0]): Promise<void> {
  try {
    await recordAuditLog(entry);
  } catch (err) {
    console.error("[LOGIN_AUDIT_ERROR]", err);
  }
}

export async function POST(req: Request) {
  try {
    const missingEnv = validateAuthEnvironment();
    if (missingEnv.length > 0) {
      console.error("[LOGIN_ENV_MISSING]", missingEnv);
      return NextResponse.json(
        {
          error: `Server misconfigured. Missing environment variable(s): ${missingEnv.join(", ")}`,
        },
        { status: 500 }
      );
    }

    const ip = getClientIp(req.headers);
    const rateKey = `login_fail:${ip}`;

    const preCheck = checkSlidingWindowRateLimit(rateKey, MAX_FAILED_ATTEMPTS, WINDOW_MS, false);
    if (!preCheck.allowed) {
      return NextResponse.json(
        {
          error: `Too many failed login attempts. Try again in ${preCheck.retryAfterSeconds}s.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(preCheck.retryAfterSeconds) },
        }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { email, mode, credential, website_hp } = parsed.data;

    // Anti-bot honeypot check
    if (website_hp && website_hp.trim().length > 0) {
      recordFailedAttempt(rateKey, WINDOW_MS);
      await safeAuditLog({
        actor: "Unknown (Bot Trap)",
        action: "LOGIN_HONEYPOT_TRIGGERED",
        target: sanitizeEmail(email),
        new_value: "Blocked automated submission",
        ip_address: ip,
      });
      return NextResponse.json({ error: "Access denied." }, { status: 403 });
    }

    const cleanEmail = sanitizeEmail(email);
    if (!isWhitelistedEmail(cleanEmail)) {
      recordFailedAttempt(rateKey, WINDOW_MS);
      await safeAuditLog({
        actor: cleanEmail,
        action: "LOGIN_DENIED_NON_WHITELIST",
        target: "TK Super Admin Vault",
        new_value: "Non-whitelisted email rejected",
        ip_address: ip,
      });
      return NextResponse.json(
        { error: "Invalid credentials or unauthorized founder email." },
        { status: 401 }
      );
    }

    if (mode === "otp_request") {
      const otpLimit = checkSlidingWindowRateLimit(`otp_req:${ip}`, 5, WINDOW_MS, true);
      if (!otpLimit.allowed) {
        return NextResponse.json(
          { error: `OTP request rate limit reached. Retry in ${otpLimit.retryAfterSeconds}s.` },
          { status: 429, headers: { "Retry-After": String(otpLimit.retryAfterSeconds) } }
        );
      }

      const { code } = createEmailOtpChallenge(cleanEmail);
      const resendKey = process.env.RESEND_API_KEY?.trim();
      let delivery: "resend" | "console" = "console";

      if (resendKey) {
        const alertsFrom =
          process.env.EMAIL_ALERTS_FROM?.trim() || "TK Vault <alerts@tkwebsolutions.in>";
        try {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: alertsFrom,
              to: [cleanEmail],
              reply_to: "billing@tkwebsolutions.in",
              subject: "Your TK Vault One-Time Login Code",
              text: `Your TK Super Admin OS verification code is ${code}. It expires in 10 minutes.`,
            }),
          });
          if (res.ok) delivery = "resend";
        } catch (err) {
          console.error("[LOGIN_RESEND_ERROR]", err);
          delivery = "console";
        }
      }

      if (delivery === "console") {
        console.info(`[TK-VAULT-OTP] Founder Email OTP for ${cleanEmail}: ${code}`);
      }

      await safeAuditLog({
        actor: cleanEmail,
        action: "LOGIN_OTP_REQUESTED",
        target: "TK Super Admin Vault",
        new_value: `Delivered via ${delivery}`,
        ip_address: ip,
      });

      return NextResponse.json({
        ok: true,
        message:
          delivery === "resend"
            ? "6-digit OTP sent to your whitelisted founder email."
            : "6-digit OTP generated (check server terminal log in local dev).",
      });
    }

    if (!credential || credential.trim().length < 4) {
      recordFailedAttempt(rateKey, WINDOW_MS);
      return NextResponse.json({ error: "Credential is required." }, { status: 400 });
    }

    const verified =
      mode === "passcode"
        ? verifyAdminPasscode(credential)
        : verifyEmailOtpChallenge(cleanEmail, credential);

    if (!verified) {
      recordFailedAttempt(rateKey, WINDOW_MS);
      await safeAuditLog({
        actor: cleanEmail,
        action: "LOGIN_FAILED",
        target: "TK Super Admin Vault",
        new_value: `Failed ${mode} verification`,
        ip_address: ip,
      });
      return NextResponse.json(
        { error: "Invalid credentials or expired OTP." },
        { status: 401 }
      );
    }

    clearRateLimit(rateKey);
    const token = await createFounderSessionToken(cleanEmail);
    const response = NextResponse.json({
      ok: true,
      user: { email: cleanEmail, name: "Tarun Singh" },
    });
    attachSessionCookie(response, token, req);

    await safeAuditLog({
      actor: "Tarun Singh",
      action: "LOGIN_SUCCESS",
      target: "TK Super Admin Vault",
      new_value: `Authenticated via ${mode}`,
      ip_address: ip,
    });

    return response;
  } catch (err) {
    console.error("[LOGIN_ERROR]", err);
    const message = err instanceof Error ? err.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
