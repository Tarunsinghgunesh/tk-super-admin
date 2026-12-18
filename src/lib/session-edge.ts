/**
 * Edge-compatible session token verifier using Web Crypto API (HMAC-SHA256).
 * Used by Next.js middleware without pulling Node-only APIs into Edge runtime.
 */

export const SESSION_COOKIE_NAME = "tk_vault_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

export interface SessionPayload {
  email: string;
  name: string;
  iat: number;
  exp: number;
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SIGNING_SECRET?.trim();
  if (secret && secret.length >= 32) {
    return secret;
  }
  // Dev fallback only — production must configure SESSION_SIGNING_SECRET
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SIGNING_SECRET must be configured with at least 32 characters in production.");
  }
  return "dev-only-tk-super-admin-fallback-signing-key-2026-bharatpur";
}

export async function verifySessionTokenEdge(token: string | undefined | null): Promise<SessionPayload | null> {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(getSessionSecret()),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const sigBytes = base64UrlToUint8Array(sigB64);
    const dataBytes = encoder.encode(payloadB64);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      dataBytes
    );
    if (!valid) return null;

    const payloadJson = new TextDecoder().decode(base64UrlToUint8Array(payloadB64));
    const payload = JSON.parse(payloadJson) as SessionPayload;

    if (!payload.email || !payload.exp || Date.now() >= payload.exp * 1000) {
      return null;
    }

    const whitelist = (process.env.OWNER_WHITELIST_EMAIL || "tarunsinghgunesh@gmail.com")
      .trim()
      .toLowerCase();
    if (payload.email.trim().toLowerCase() !== whitelist) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export async function signSessionTokenEdge(payload: SessionPayload): Promise<string> {
  const encoder = new TextEncoder();
  const payloadB64 = uint8ArrayToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(getSessionSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  const sigB64 = uint8ArrayToBase64Url(new Uint8Array(sigBuffer));
  return `${payloadB64}.${sigB64}`;
}
