import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  SessionPayload,
  getSessionSecret,
  signSessionTokenEdge,
  verifySessionTokenEdge,
} from "./session-edge";

interface OtpChallenge {
  otpHash: string;
  email: string;
  expiresAt: number;
  attempts: number;
}

const globalAuthStore = globalThis as unknown as {
  __tkOtpChallenge?: OtpChallenge | null;
};

export function validateAuthEnvironment(): string[] {
  if (process.env.NODE_ENV !== "production") {
    return [];
  }
  const missing: string[] = [];
  if (!process.env.OWNER_WHITELIST_EMAIL?.trim()) {
    missing.push("OWNER_WHITELIST_EMAIL");
  }
  if (!process.env.ADMIN_PASSCODE?.trim()) {
    missing.push("ADMIN_PASSCODE");
  }
  const signingSecret = process.env.SESSION_SIGNING_SECRET?.trim();
  if (!signingSecret || signingSecret.length < 32) {
    missing.push("SESSION_SIGNING_SECRET (min 32 chars)");
  }
  return missing;
}

export function getWhitelistedFounderEmail(): string {
  return (process.env.OWNER_WHITELIST_EMAIL || "tarunsinghgunesh@gmail.com")
    .trim()
    .toLowerCase();
}

export function getAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || "TK-VAULT-2026-DEV").trim();
}

/**
 * Constant-time string comparison using SHA-256 digests so buffer lengths always match.
 */
export function constantTimeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function isWhitelistedEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const whitelist = getWhitelistedFounderEmail();
  return constantTimeCompare(normalized, whitelist);
}

export function verifyAdminPasscode(passcode: string): boolean {
  const expected = getAdminPasscode();
  return constantTimeCompare(passcode.trim(), expected);
}

export function createEmailOtpChallenge(email: string): { code: string; expiresAt: number } {
  const code = String(crypto.randomInt(100000, 1000000));
  const otpHash = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${email.toLowerCase()}:${code}`)
    .digest("hex");
  const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes
  globalAuthStore.__tkOtpChallenge = {
    otpHash,
    email: email.toLowerCase(),
    expiresAt,
    attempts: 0,
  };
  return { code, expiresAt };
}

export function verifyEmailOtpChallenge(email: string, code: string): boolean {
  const challenge = globalAuthStore.__tkOtpChallenge;
  if (!challenge) return false;
  if (Date.now() > challenge.expiresAt) {
    globalAuthStore.__tkOtpChallenge = null;
    return false;
  }
  if (!constantTimeCompare(email.toLowerCase(), challenge.email)) {
    return false;
  }
  if (challenge.attempts >= 5) {
    globalAuthStore.__tkOtpChallenge = null;
    return false;
  }
  challenge.attempts += 1;

  const candidateHash = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${email.toLowerCase()}:${code.trim()}`)
    .digest("hex");

  const valid = constantTimeCompare(candidateHash, challenge.otpHash);
  if (valid) {
    globalAuthStore.__tkOtpChallenge = null;
  }
  return valid;
}

export async function createFounderSessionToken(email: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    email: email.trim().toLowerCase(),
    name: "Tarun Singh",
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  return signSessionTokenEdge(payload);
}

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return process.env.NODE_ENV === "production";
  }
}

export function attachSessionCookie(res: NextResponse, token: string, req: Request): void {
  const secure = process.env.NODE_ENV === "production" ? true : isSecureRequest(req);
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse, req: Request): void {
  const secure = process.env.NODE_ENV === "production" ? true : isSecureRequest(req);
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 0,
  });
}

export async function getFounderSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionTokenEdge(token);
}

export async function requireFounderSession(): Promise<
  { ok: true; session: SessionPayload } | { ok: false; response: NextResponse }
> {
  const session = await getFounderSession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unauthorized: Founder session required." },
        { status: 401 }
      ),
    };
  }
  return { ok: true, session };
}
