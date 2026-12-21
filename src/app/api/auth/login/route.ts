import { NextResponse } from "next/server";
import {
  checkEmailAccessNow,
  clearAccountOtpFailure,
  MAX_OTP_ACCOUNT_FAILURES,
  recordAccountOtpFailure,
} from "@/lib/accessControl";
import {
  attachSessionCookie,
  createEmailOtpChallenge,
  createTeamSessionToken,
  isAuthorizedDomainEmail,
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
const WINDOW_MS = 15 * 60 * 1000;

async function safeAuditLog(entry: Parameters<typeof recordAuditLog>[0]): Promise<void> {
  try {
    await recordAuditLog(entry);
  } catch (err) {
    console.error("[LOGIN_AUDIT_ERROR]", err instanceof Error ? err.message : "unknown");
  }
}

export async function POST(req: Request) {
  try {
    const missingEnv = validateAuthEnvironment();
    if (missingEnv.length > 0) {
      return NextResponse.json(
        { error: "Server authentication configuration incomplete." },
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
      return NextResponse.json({ error: "Validation failed." }, { status: 400 });
    }

    const { email, mode, credential, challengeToken, website_hp } = parsed.data;

    if (website_hp && website_hp.trim().length > 0) {
      recordFailedAttempt(rateKey, WINDOW_MS);
      return NextResponse.json({ error: "Access denied." }, { status: 403 });
    }

    const cleanEmail = sanitizeEmail(email);

    // Strict domain + team roster enforcement: reject non-@tkwebsolutions.in with HTTP 403
    const member = isAuthorizedDomainEmail(cleanEmail);
    if (!member) {
      recordFailedAttempt(rateKey, WINDOW_MS);
      await safeAuditLog({
        actor: cleanEmail || "anonymous",
        action: "LOGIN_REJECTED_NON_DOMAIN_403",
        target: "TK Super Admin Vault",
        new_value: "Rejected non-@tkwebsolutions.in login attempt",
        ip_address: ip,
      });
      return NextResponse.json(
        {
          error:
            "403 Forbidden: Access restricted strictly to authorized @tkwebsolutions.in team accounts.",
        },
        { status: 403 }
      );
    }

    // Per-account Access ON/OFF & OTP Lockout Check
    const accessCheck = await checkEmailAccessNow(cleanEmail);
    if (!accessCheck.allowed) {
      await safeAuditLog({
        actor: `${member.name} (${cleanEmail})`,
        action: accessCheck.status === 423 ? "LOGIN_BLOCKED_OTP_LOCKED" : "LOGIN_BLOCKED_DISABLED",
        target: "TK Super Admin Vault",
        new_value: accessCheck.reason || "Blocked",
        ip_address: ip,
      });
      return NextResponse.json(
        { error: accessCheck.reason || "403 Forbidden: Account disabled or locked." },
        { status: accessCheck.status === 423 ? 423 : 403 }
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

      const { code, challengeToken: nextChallenge } = createEmailOtpChallenge(cleanEmail);
      const resendKey = process.env.RESEND_API_KEY?.trim();
      let delivery: "resend" | "console" = "console";

      if (resendKey) {
        const alertsFrom =
          process.env.EMAIL_ALERTS_FROM?.trim() || "TK Vault <hello@tkwebsolutions.in>";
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
              reply_to: "support@tkwebsolutions.in",
              subject: `[TK Vault OTP] Verification Code for ${member.name} (5 Min)`,
              text: `Namaste ${member.name},\n\nYour TK Vault 6-digit verification OTP is: ${code}\nRole: ${member.designation}\nExpires in 5 minutes.\nRequest IP: ${ip}`,
            }),
          });
          if (res.ok) delivery = "resend";
        } catch {
          delivery = "console";
        }
      }

      if (delivery === "console" && process.env.NODE_ENV !== "production") {
        console.info(`[TK-VAULT-DEV-OTP] ${cleanEmail} -> ${code}`);
      }

      await safeAuditLog({
        actor: `${member.name} (${cleanEmail})`,
        action: "LOGIN_OTP_REQUESTED",
        target: "TK Super Admin Vault",
        new_value: `Role: ${member.role} | Delivered via ${delivery}`,
        ip_address: ip,
      });

      return NextResponse.json({
        ok: true,
        challengeToken: nextChallenge,
        roleLabel: `${member.name} — ${member.designation}`,
        message:
          delivery === "resend"
            ? `6-digit OTP dispatched to ${cleanEmail} (valid for 5 minutes).`
            : `6-digit OTP generated for ${cleanEmail} (check dev server terminal).`,
      });
    }

    if (!credential || credential.trim().length < 4) {
      recordFailedAttempt(rateKey, WINDOW_MS);
      return NextResponse.json({ error: "Verification code is required." }, { status: 400 });
    }

    let verified = false;
    if (mode === "passcode") {
      // Emergency backup passcode permitted ONLY for Super Admin (@tkwebsolutions.in founder account)
      if (member.role !== "super_admin") {
        return NextResponse.json(
          { error: "Please use Email OTP verification for team member sign-in." },
          { status: 403 }
        );
      }
      verified = verifyAdminPasscode(credential);
    } else {
      verified = verifyEmailOtpChallenge(cleanEmail, credential, challengeToken);
    }

    if (!verified) {
      recordFailedAttempt(rateKey, WINDOW_MS);
      let lockMessage = "Invalid verification code or expired 5-minute OTP.";
      let statusCode = 401;

      if (mode === "otp_verify") {
        const lockOutcome = await recordAccountOtpFailure(member.id, ip);
        if (lockOutcome.lockedNow) {
          statusCode = 423;
          lockMessage = `Account locked after ${MAX_OTP_ACCOUNT_FAILURES} failed OTP attempts. Ask Super Admin to unlock.`;
          await safeAuditLog({
            actor: `${member.name} (${cleanEmail})`,
            action: "ACCOUNT_OTP_LOCKED",
            target: "TK Super Admin Vault",
            new_value: `Locked after ${lockOutcome.failedOtpCount} failed attempts`,
            ip_address: ip,
          });
        } else {
          const remaining = Math.max(0, MAX_OTP_ACCOUNT_FAILURES - lockOutcome.failedOtpCount);
          lockMessage = `Invalid OTP code (${remaining} attempt(s) left before account lockout).`;
        }
      }

      await safeAuditLog({
        actor: `${member.name} (${cleanEmail})`,
        action: "LOGIN_FAILED",
        target: "TK Super Admin Vault",
        new_value: `Failed ${mode} verification`,
        ip_address: ip,
      });
      return NextResponse.json({ error: lockMessage }, { status: statusCode });
    }

    clearRateLimit(rateKey);
    await clearAccountOtpFailure(member.id);
    const token = await createTeamSessionToken(member, cleanEmail);
    const response = NextResponse.json({
      ok: true,
      user: {
        email: cleanEmail,
        name: member.name,
        role: member.role,
        designation: member.designation,
      },
    });
    attachSessionCookie(response, token, req);

    await safeAuditLog({
      actor: `${member.name} (${member.designation})`,
      action: "LOGIN_SUCCESS",
      target: "TK Super Admin Vault",
      new_value: `Authenticated (${member.role}) via ${mode}`,
      ip_address: ip,
    });

    return response;
  } catch {
    return NextResponse.json({ error: "Authentication server error." }, { status: 500 });
  }
}
