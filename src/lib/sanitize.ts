/**
 * Strict XSS and control-character sanitization helpers.
 * Strips HTML tags, dangerous URI schemes, and null bytes from user-supplied text.
 */
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const HTML_TAG_RE = /<[^>]*>/g;
const DANGEROUS_SCHEME_RE = /(javascript|data|vbscript)\s*:/gi;

export function sanitizeText(input: string, maxLength = 2000): string {
  if (typeof input !== "string") return "";
  return input
    .replace(CONTROL_CHARS_RE, "")
    .replace(HTML_TAG_RE, "")
    .replace(DANGEROUS_SCHEME_RE, "")
    .trim()
    .slice(0, maxLength);
}

export function sanitizeOptionalText(input: string | null | undefined, maxLength = 2000): string | null {
  if (input === undefined || input === null) return null;
  const cleaned = sanitizeText(input, maxLength);
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeUrl(input: string): string {
  const cleaned = sanitizeText(input, 1000);
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "https://tkwebsolutions.in";
    }
    return parsed.toString();
  } catch {
    if (cleaned.startsWith("/")) return cleaned;
    return "https://tkwebsolutions.in";
  }
}

export function sanitizeEmail(input: string): string {
  return sanitizeText(input, 254).toLowerCase();
}
