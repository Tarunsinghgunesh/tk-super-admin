import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { updateSettingsSchema } from "@/lib/validation";
import { AppSettings } from "@/types/vault";

export async function PATCH(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const result = await mutateLocalOrSupabase(
    async (sb) => {
      const { data: before } = await sb
        .from("app_settings")
        .select("*")
        .eq("id", "default")
        .single();
      const patch: Partial<AppSettings> = { updated_at: new Date().toISOString() };
      if (d.global_commission_rate !== undefined)
        patch.global_commission_rate = Number(d.global_commission_rate.toFixed(2));
      if (d.default_upi_vpa !== undefined)
        patch.default_upi_vpa = sanitizeText(d.default_upi_vpa, 120);
      if (d.company_address !== undefined)
        patch.company_address = sanitizeText(d.company_address, 240);
      if (d.company_phone !== undefined)
        patch.company_phone = sanitizeText(d.company_phone, 30);

      const { data: after, error } = await sb
        .from("app_settings")
        .update(patch)
        .eq("id", "default")
        .select()
        .single();
      if (error || !after) throw new Error(error?.message || "Settings update failed");
      return { before: before as AppSettings, after: after as AppSettings };
    },
    (db) => {
      const before = { ...db.settings };
      if (d.global_commission_rate !== undefined)
        db.settings.global_commission_rate = Number(d.global_commission_rate.toFixed(2));
      if (d.default_upi_vpa !== undefined)
        db.settings.default_upi_vpa = sanitizeText(d.default_upi_vpa, 120);
      if (d.company_address !== undefined)
        db.settings.company_address = sanitizeText(d.company_address, 240);
      if (d.company_phone !== undefined)
        db.settings.company_phone = sanitizeText(d.company_phone, 30);
      db.settings.updated_at = new Date().toISOString();
      return { before, after: db.settings };
    }
  );

  await recordAuditLog({
    actor: auth.session.name,
    action: "SETTINGS_UPDATED",
    target: "TK Super Admin Global Settings",
    old_value: `rate=${result.before.global_commission_rate}%, upi=${result.before.default_upi_vpa}`,
    new_value: `rate=${result.after.global_commission_rate}%, upi=${result.after.default_upi_vpa}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, settings: result.after });
}
