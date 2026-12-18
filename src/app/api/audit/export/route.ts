import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { reportExportAuditSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = reportExportAuditSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  await recordAuditLog({
    actor: auth.session.name,
    action: "report_exported",
    target: `${sanitizeText(d.vertical, 60)} — ${sanitizeText(d.scope, 160)}`,
    new_value: `format=${d.format.toUpperCase()}, rows=${d.row_count}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
