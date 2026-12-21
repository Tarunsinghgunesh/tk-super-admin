import crypto from "crypto";
import { getSessionSecret } from "./session-edge";
import type { VerticalType } from "@/types/vault";

export interface ShareableUpiPayload {
  id: string;
  reference_no: string;
  client_name: string;
  service_label: string;
  vertical: VerticalType;
  amount: number;
  vpa: string;
  upi_uri: string;
  prepared_by: string;
  exp: number;
}

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(input: string): string {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = (4 - (b64.length % 4)) % 4;
  return Buffer.from(b64 + "=".repeat(pad), "base64").toString("utf8");
}

export function createUpiLinkToken(
  payload: Omit<ShareableUpiPayload, "exp">,
  ttlDays = 30
): string {
  const fullPayload: ShareableUpiPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlDays * 86400,
  };
  const bodyB64 = toBase64Url(JSON.stringify(fullPayload));
  const sigB64 = crypto
    .createHmac("sha256", getSessionSecret())
    .update(bodyB64)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${bodyB64}.${sigB64}`;
}

export function verifyUpiLinkToken(token: string): ShareableUpiPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [bodyB64, sigB64] = parts;
  if (!bodyB64 || !sigB64) return null;

  try {
    const expectedSig = crypto
      .createHmac("sha256", getSessionSecret())
      .update(bodyB64)
      .digest("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const a = Buffer.from(sigB64, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    const parsed = JSON.parse(fromBase64Url(bodyB64)) as ShareableUpiPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
