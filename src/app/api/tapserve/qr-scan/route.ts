import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { adminTestQrScanSchema } from "@/lib/validation";
import { QrScanEvent } from "@/types/vault";

export async function POST(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = adminTestQrScanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const cleanCode = sanitizeText(d.source_code, 32).toUpperCase();
  const ua = sanitizeText(req.headers.get("user-agent") || "TK Vault Simulator", 240);

  const created = await mutateLocalOrSupabase(
    async (sb) => {
      const { data: prop } = await sb
        .from("properties")
        .select("id, name, property_code")
        .eq("id", d.property_id)
        .single();
      if (!prop) return null;

      const row: QrScanEvent = {
        id: crypto.randomUUID(),
        property_id: prop.id,
        source_type: d.source_type,
        source_code: cleanCode,
        user_agent: ua,
        device_type: d.device_type,
        scanned_at: new Date().toISOString(),
      };
      const { error } = await sb.from("qr_scans").insert(row);
      if (error) throw new Error(error.message);
      return { row, propertyName: `${prop.name} (${prop.property_code})` };
    },
    (db) => {
      const prop = db.properties.find((p) => p.id === d.property_id);
      if (!prop) return null;
      const row: QrScanEvent = {
        id: crypto.randomUUID(),
        property_id: prop.id,
        source_type: d.source_type,
        source_code: cleanCode,
        user_agent: ua,
        device_type: d.device_type,
        scanned_at: new Date().toISOString(),
      };
      db.qr_scans.unshift(row);
      return { row, propertyName: `${prop.name} (${prop.property_code})` };
    }
  );

  if (!created) {
    return NextResponse.json({ error: "Property not found." }, { status: 404 });
  }

  await recordAuditLog({
    actor: auth.session.name,
    action: "QR_SCAN_TESTED",
    target: created.propertyName,
    new_value: `${created.row.source_type.toUpperCase()} #${created.row.source_code} (${created.row.device_type})`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, scan: created.row }, { status: 201 });
}
