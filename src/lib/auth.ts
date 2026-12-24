import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { checkEmailAccessNow } from "./accessControl";
import {
  resolveAuthorizedMemberByEmail,
  type TeamMemberProfile,
  type VaultRole,
} from "./rbac";
import {
  SESSION_COOKIE_NAME,
  SessionPayload,
  getEffectiveSessionVersion,
  getSessionSecret,
  getSessionTtlSeconds,
  signSessionTokenEdge,
  verifySessionTokenEdge,
} from "./session-edge";

interface OtpChallenge {
  otpHash: string;
  email: string;
  jti: string;
  expiresAt: number;
  attempts: number;
}

const globalAuthStore = globalThis as unknown as {
  __tkOtpChallenges?: Map<string, OtpChallenge>;
};

function getOtpMap(): Map<string, OtpChallenge> {
  if (!globalAuthStore.__tkOtpChallenges) {
    globalAuthStore.__tkOtpChallenges = new Map<string, OtpChallenge>();
  }
  return globalAuthStore.__tkOtpChallenges;
}

export function validateAuthEnvironment(): string[] {
  if (process.env.NODE_ENV !== "production") {
    return [];
  }
  const missing: string[] = [];
  const signingSecret = process.env.SESSION_SIGNING_SECRET?.trim();
  if (!signingSecret || signingSecret.length < 32) {
    missing.push("SESSION_SIGNING_SECRET (min 32 chars)");
  }
  return missing;
}

export function getAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || "TK-VAULT-2026-DEV").trim();
}

export function constantTimeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function isAuthorizedDomainEmail(email: string): TeamMemberProfile | null {
  return resolveAuthorizedMemberByEmail(email);
}

export function verifyAdminPasscode(passcode: string): boolean {
  const expected = getAdminPasscode();
  return Boolean(expected) && constantTimeCompare(passcode.trim(), expected);
}

export function createEmailOtpChallenge(email: string): {
  code: string;
  challengeToken: string;
  expiresAt: number;
} {
  const cleanEmail = email.trim().toLowerCase();
  const code = String(crypto.randomInt(100000, 1000000));
  const jti = crypto.randomBytes(12).toString("hex");
  const expiresAt = Date.now() + 5 * 60 * 1000; // Strict 5-minute TTL
  const otpHash = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${cleanEmail}:${code}:${jti}:${expiresAt}`)
    .digest("hex");

  const payload = { email: cleanEmail, otpHash, jti, expiresAt };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  const map = getOtpMap();
  map.set(cleanEmail, { otpHash, email: cleanEmail, jti, expiresAt, attempts: 0 });
  if (map.size > 200) {
    const now = Date.now();
    for (const [k, v] of map.entries()) {
      if (v.expiresAt <= now) map.delete(k);
    }
  }

  return {
    code,
    challengeToken: `${encoded}.${sig}`,
    expiresAt,
  };
}

export function verifyEmailOtpChallenge(
  email: string,
  code: string,
  challengeToken?: string
): boolean {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.trim();
  if (!/^\d{6}$/.test(cleanCode)) return false;

  // 1. Stateless signed token verification (serverless-safe across Vercel lambdas)
  if (challengeToken && challengeToken.includes(".")) {
    const [encoded, sig] = challengeToken.split(".");
    if (encoded && sig) {
      const expectedSig = crypto
        .createHmac("sha256", getSessionSecret())
        .update(encoded)
        .digest("base64url");
      if (constantTimeCompare(sig, expectedSig)) {
        try {
          const parsed = JSON.parse(
            Buffer.from(encoded, "base64url").toString("utf8")
          ) as { email: string; otpHash: string; jti: string; expiresAt: number };
          if (
            parsed.email === cleanEmail &&
            Date.now() <= parsed.expiresAt
          ) {
            const candidateHash = crypto
              .createHmac("sha256", getSessionSecret())
              .update(`${cleanEmail}:${cleanCode}:${parsed.jti}:${parsed.expiresAt}`)
              .digest("hex");
            if (constantTimeCompare(candidateHash, parsed.otpHash)) {
              getOtpMap().delete(cleanEmail);
              return true;
            }
          }
        } catch {
          // Fall through to in-memory challenge
        }
      }
    }
  }

  // 2. Fallback to runtime challenge map
  const map = getOtpMap();
  const challenge = map.get(cleanEmail);
  if (!challenge) return false;
  if (Date.now() > challenge.expiresAt) {
    map.delete(cleanEmail);
    return false;
  }
  if (challenge.attempts >= 5) {
    map.delete(cleanEmail);
    return false;
  }
  challenge.attempts += 1;

  const candidateHash = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${cleanEmail}:${cleanCode}:${challenge.jti}:${challenge.expiresAt}`)
    .digest("hex");

  const valid = constantTimeCompare(candidateHash, challenge.otpHash);
  if (valid) {
    map.delete(cleanEmail);
  }
  return valid;
}

export async function createTeamSessionToken(member: TeamMemberProfile, emailUsed: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const ttlSeconds = getSessionTtlSeconds();
  const payload: SessionPayload = {
    v: getEffectiveSessionVersion(),
    email: emailUsed.trim().toLowerCase(),
    name: member.name,
    role: member.role,
    designation: member.designation,
    iat: now,
    exp: now + ttlSeconds,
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
  const ttlSeconds = getSessionTtlSeconds();
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: ttlSeconds,
    expires: new Date(Date.now() + ttlSeconds * 1000),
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
    expires: new Date(0),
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
        { error: "Unauthorized: @tkwebsolutions.in Vault session required." },
        { status: 401 }
      ),
    };
  }
  const access = await checkEmailAccessNow(session.email);
  if (!access.allowed) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: access.reason || "403 Forbidden: Access disabled or locked." },
        { status: access.status }
      ),
    };
  }
  return { ok: true, session };
}

export async function requireVaultRoles(
  allowedRoles: VaultRole[],
  actionLabel = "this action"
): Promise<
  { ok: true; session: SessionPayload } | { ok: false; response: NextResponse }
> {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth;
  if (!allowedRoles.includes(auth.session.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `403 Forbidden: Role '${auth.session.designation}' is not permitted for ${actionLabel}.`,
        },
        { status: 403 }
      ),
    };
  }
  return auth;
}
