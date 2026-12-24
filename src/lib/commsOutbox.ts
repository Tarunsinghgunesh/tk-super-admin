import crypto from "crypto";
import { mutateLocalOrSupabase } from "./db";
import { SessionPayload } from "./session-edge";
import { sanitizeOptionalText, sanitizeText } from "./sanitize";
import {
  CommsAudience,
  CommsCategory,
  CommsChannel,
  CommsDeliveryStatus,
  CommsPriority,
  CommunicationLog,
  CommunicationRecipient,
  FounderSealMeta,
} from "@/types/vault";

// Unambiguous uppercase alphabet: excludes 0, O, 1, I, L to prevent visual confusion
const UNAMBIGUOUS_SEAL_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function formatIstEmailTimestamp(isoOrDate: string | Date = new Date()): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return String(isoOrDate);
  const datePart = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
  const timePart = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
    .format(d)
    .toUpperCase();
  return `${datePart}, ${timePart} IST`;
}

export function buildSessionAuditId(session?: Pick<SessionPayload, "email" | "iat"> | null): string {
  if (!session) return "system";
  return crypto
    .createHash("sha256")
    .update(`${session.email}:${session.iat}`)
    .digest("hex")
    .slice(0, 16);
}

export function buildFounderSealMeta(
  actorName: string,
  validUntil?: string | null,
  signedAtIso?: string
): FounderSealMeta {
  const nowIso = signedAtIso || new Date().toISOString();
  const digest = crypto
    .createHash("sha256")
    .update(`${actorName}:${nowIso}:${validUntil || ""}`)
    .digest();
  let sealCode = "";
  for (let i = 0; i < 8; i++) {
    sealCode += UNAMBIGUOUS_SEAL_ALPHABET[digest[i] % UNAMBIGUOUS_SEAL_ALPHABET.length];
  }
  return {
    signed_by: "Tarun Singh",
    designation: "Founder & CEO, TK Web Solutions",
    seal_id: `TK-SEAL-${sealCode}`,
    valid_until: validUntil || null,
    signed_at: nowIso,
  };
}

export async function recordCommunicationLog(input: {
  id?: string;
  sender_name: string;
  sender_role: SessionPayload["role"];
  sender_email: string;
  sender_session_id: string;
  recipients: CommunicationRecipient[];
  channel: CommsChannel;
  category: CommsCategory;
  priority: CommsPriority;
  audience?: CommsAudience;
  subject: string;
  full_message: string;
  attachment_filename?: string | null;
  founder_seal?: boolean;
  founder_seal_meta?: FounderSealMeta | null;
  valid_until?: string | null;
  delivery_status: CommsDeliveryStatus;
  provider_ref?: string | null;
  deep_link?: string | null;
  source_type?: string | null;
  source_id?: string | null;
  sent_at?: string | null;
}): Promise<CommunicationLog> {
  const nowIso = new Date().toISOString();
  const cleanFull = sanitizeText(input.full_message, 8000);
  const recipientSummary =
    input.recipients
      .map((r) => r.name || r.email || r.phone)
      .filter(Boolean)
      .join(", ") || "Unspecified";

  const row: CommunicationLog = {
    id: input.id || crypto.randomUUID(),
    sender_name: sanitizeText(input.sender_name, 120),
    sender_role: input.sender_role,
    sender_email: sanitizeText(input.sender_email, 160).toLowerCase(),
    sender_session_id: sanitizeText(input.sender_session_id, 64),
    recipient_summary: sanitizeText(recipientSummary, 300),
    recipients: input.recipients,
    channel: input.channel,
    category: input.category,
    priority: input.priority,
    audience: input.audience || "internal_team",
    subject: sanitizeText(input.subject, 240),
    message_preview: cleanFull.slice(0, 180),
    full_message: cleanFull,
    attachment_filename: sanitizeOptionalText(input.attachment_filename, 160),
    founder_seal: Boolean(input.founder_seal),
    founder_seal_meta: input.founder_seal_meta || null,
    valid_until: sanitizeOptionalText(input.valid_until, 30),
    delivery_status: input.delivery_status,
    provider_ref: sanitizeOptionalText(input.provider_ref, 200),
    deep_link: sanitizeOptionalText(input.deep_link, 300),
    source_type: sanitizeOptionalText(input.source_type, 60),
    source_id: sanitizeOptionalText(input.source_id, 120),
    sent_at: input.sent_at !== undefined ? input.sent_at : input.delivery_status !== "queued" ? nowIso : null,
    created_at: nowIso,
  };

  try {
    return await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb
          .from("communication_logs")
          .insert(row)
          .select()
          .single();
        if (error || !data) {
          console.error("[COMMS_LOG_INSERT_ERROR]", error?.message || "Insert failed");
          return row;
        }
        return data as CommunicationLog;
      },
      (db) => {
        db.communication_logs = [row, ...(db.communication_logs || [])].slice(0, 500);
        return row;
      }
    );
  } catch (err) {
    console.error("[COMMS_LOG_ERROR]", err);
    return row;
  }
}

export async function updateCommunicationLog(
  id: string,
  patch: Partial<CommunicationLog>
): Promise<CommunicationLog | null> {
  try {
    return await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb
          .from("communication_logs")
          .update(patch)
          .eq("id", id)
          .select()
          .single();
        if (error || !data) return null;
        return data as CommunicationLog;
      },
      (db) => {
        const list = db.communication_logs || [];
        const idx = list.findIndex((l) => l.id === id);
        if (idx === -1) return null;
        const updated = { ...list[idx], ...patch };
        list[idx] = updated;
        db.communication_logs = list;
        return updated;
      }
    );
  } catch (err) {
    console.error("[COMMS_LOG_UPDATE_ERROR]", err);
    return null;
  }
}

/**
 * RBAC log visibility:
 * - Super Admin: ALL organization logs
 * - Manager / Account Manager: own sent + directly addressed + internal team operational notices
 * - Media: ONLY assigned task alerts (category === "task") addressing them (or sent by them)
 */
export function filterCommunicationLogsForSession(
  logs: CommunicationLog[],
  session: Pick<SessionPayload, "role" | "email" | "name">
): CommunicationLog[] {
  if (session.role === "super_admin") return logs;

  const myEmail = session.email.trim().toLowerCase();
  const myName = session.name.trim().toLowerCase();

  const isAddressedToMe = (log: CommunicationLog) =>
    (log.recipients || []).some(
      (r) =>
        (r.email && r.email.trim().toLowerCase() === myEmail) ||
        (r.name && r.name.trim().toLowerCase() === myName)
    );

  if (session.role === "media") {
    return logs.filter(
      (log) =>
        log.category === "task" &&
        (isAddressedToMe(log) || log.sender_email.trim().toLowerCase() === myEmail)
    );
  }

  // Manager & Account Manager: own dispatches + direct notifications + internal operational notices
  return logs.filter((log) => {
    if (log.sender_email.trim().toLowerCase() === myEmail) return true;
    if (isAddressedToMe(log)) return true;
    return (
      log.audience === "internal_team" &&
      ["announcement", "timetable", "update", "news", "offer"].includes(log.category)
    );
  });
}
