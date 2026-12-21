import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { updateInboxSchema } from "@/lib/validation";
import { InboxMessage } from "@/types/vault";

export async function PATCH(req: Request) {
  const auth = await requireVaultRoles(["super_admin", "manager"], "managing leads & inbox");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = updateInboxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const updated = await mutateLocalOrSupabase(
    async (sb) => {
      const patch: Partial<InboxMessage> = {};
      if (d.is_read !== undefined) patch.is_read = d.is_read;
      if (d.reply_notes !== undefined) patch.reply_notes = sanitizeText(d.reply_notes, 2000);
      if (d.status !== undefined) patch.status = d.status;
      if (d.priority !== undefined) patch.priority = d.priority;
      const { data, error } = await sb
        .from("inbox_messages")
        .update(patch)
        .eq("id", d.id)
        .select()
        .single();
      if (error || !data) return null;
      return data as InboxMessage;
    },
    (db) => {
      const row = db.inbox_messages.find((m) => m.id === d.id);
      if (!row) return null;
      if (d.is_read !== undefined) row.is_read = d.is_read;
      if (d.reply_notes !== undefined) row.reply_notes = sanitizeText(d.reply_notes, 2000);
      if (d.status !== undefined) row.status = d.status;
      if (d.priority !== undefined) row.priority = d.priority;
      return row;
    }
  );

  if (!updated) {
    return NextResponse.json({ error: "Message not found." }, { status: 404 });
  }

  await recordAuditLog({
    actor: auth.session.name,
    action: "INBOX_MESSAGE_UPDATED",
    target: `${updated.channel.toUpperCase()}: ${updated.sender_name}`,
    new_value: `read=${updated.is_read}, status=${updated.status}, priority=${updated.priority}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, message: updated });
}
