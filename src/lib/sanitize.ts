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

/**
 * Normalizes DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD, or ISO strings into YYYY-MM-DD.
 * Returns null if unparseable and allowNull is true; otherwise returns a safe fallback date.
 */
export function normalizeDateToIso(
  input: string | null | undefined,
  fallbackDaysOffset = 0,
  allowNull = false
): string | null {
  const fallback = new Date(Date.now() + fallbackDaysOffset * 86400000)
    .toISOString()
    .slice(0, 10);

  if (!input || typeof input !== "string") {
    return allowNull ? null : fallback;
  }

  const trimmed = input.trim();
  if (!trimmed || trimmed.toUpperCase() === "NIL") {
    return allowNull ? null : fallback;
  }

  // Already YYYY-MM-DD or ISO timestamp starting with YYYY-MM-DD
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    const parsed = new Date(`${candidate}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) return candidate;
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, "0");
    const mm = dmyMatch[2].padStart(2, "0");
    const yyyy = dmyMatch[3];
    const candidate = `${yyyy}-${mm}-${dd}`;
    const parsed = new Date(`${candidate}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) return candidate;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return allowNull ? null : fallback;
}
