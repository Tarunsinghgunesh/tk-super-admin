import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail, sanitizeText } from "@/lib/sanitize";
import { updateSettingsSchema } from "@/lib/validation";
import { AppSettings } from "@/types/vault";

export async function PATCH(req: Request) {
  const auth = await requireVaultRoles(["super_admin"], "updating Vault settings");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const patch: Partial<AppSettings> = { updated_at: new Date().toISOString() };
  if (d.global_commission_rate !== undefined)
    patch.global_commission_rate = Number(d.global_commission_rate.toFixed(2));
  if (d.default_suspension_message !== undefined)
    patch.default_suspension_message = sanitizeText(d.default_suspension_message, 400);
  if (d.default_upi_vpa !== undefined)
    patch.default_upi_vpa = sanitizeText(d.default_upi_vpa, 120);
  if (d.invoice_prefix !== undefined)
    patch.invoice_prefix = sanitizeText(d.invoice_prefix, 40);
  if (d.agreement_prefix !== undefined)
    patch.agreement_prefix = sanitizeText(d.agreement_prefix, 40);
  if (d.default_gst_rate !== undefined)
    patch.default_gst_rate = Number(d.default_gst_rate.toFixed(2));
  if (d.founder_name !== undefined)
    patch.founder_name = sanitizeText(d.founder_name, 120);
  if (d.company_name !== undefined)
    patch.company_name = sanitizeText(d.company_name, 160);
  if (d.company_address !== undefined)
    patch.company_address = sanitizeText(d.company_address, 240);
  if (d.company_phone !== undefined)
    patch.company_phone = sanitizeText(d.company_phone, 30);
  if (d.company_email !== undefined)
    patch.company_email = sanitizeEmail(d.company_email);
  if (d.company_website !== undefined)
    patch.company_website = sanitizeText(d.company_website, 160);
  if (d.gst_udyam_note !== undefined)
    patch.gst_udyam_note = sanitizeText(d.gst_udyam_note, 240);
  if (d.document_footer_text !== undefined)
    patch.document_footer_text = sanitizeText(d.document_footer_text, 240);
  if (d.alert_chime_enabled !== undefined)
    patch.alert_chime_enabled = d.alert_chime_enabled;
  if (d.alert_tone !== undefined)
    patch.alert_tone = d.alert_tone;
  if (d.push_notifications_enabled !== undefined)
    patch.push_notifications_enabled = d.push_notifications_enabled;
  if (d.platform_fee_rate !== undefined)
    patch.platform_fee_rate = Number(d.platform_fee_rate.toFixed(2));
  if (d.min_order_bill_for_fee !== undefined)
    patch.min_order_bill_for_fee = Number(d.min_order_bill_for_fee.toFixed(2));
  if (d.default_markup_pct !== undefined)
    patch.default_markup_pct = Number(d.default_markup_pct.toFixed(2));
  if (d.loyalty_target_points !== undefined)
    patch.loyalty_target_points = d.loyalty_target_points;
  if (d.loyalty_reward_offer !== undefined)
    patch.loyalty_reward_offer = sanitizeText(d.loyalty_reward_offer, 160);

  try {
    const result = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: before } = await sb
          .from("app_settings")
          .select("*")
          .eq("id", "default")
          .single();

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
        db.settings = { ...db.settings, ...patch };
        return { before, after: db.settings };
      }
    );

    const ip = getClientIp(req.headers);
    const trackedKeys: Array<keyof AppSettings> = [
      "company_name",
      "founder_name",
      "company_address",
      "company_phone",
      "company_email",
      "company_website",
      "gst_udyam_note",
      "document_footer_text",
      "global_commission_rate",
      "default_suspension_message",
      "default_upi_vpa",
      "invoice_prefix",
      "agreement_prefix",
      "default_gst_rate",
      "alert_chime_enabled",
      "alert_tone",
      "push_notifications_enabled",
      "platform_fee_rate",
      "min_order_bill_for_fee",
      "default_markup_pct",
      "loyalty_target_points",
      "loyalty_reward_offer",
    ];

    const changedFields = trackedKeys.filter(
      (k) => String(result.before[k]) !== String(result.after[k])
    );

    if (changedFields.length === 0) {
      await recordAuditLog({
        actor: auth.session.name,
        action: "SETTINGS_UPDATED",
        target: "TK Super Admin Global Settings",
        old_value: "unchanged",
        new_value: "saved",
        ip_address: ip,
      });
    } else {
      await Promise.all(
        changedFields.map((key) =>
          recordAuditLog({
            actor: auth.session.name,
            action: "SETTINGS_UPDATED",
            target: `app_settings.${String(key)}`,
            old_value: String(result.before[key]),
            new_value: String(result.after[key]),
            ip_address: ip,
          })
        )
      );
    }

    return NextResponse.json({ ok: true, settings: result.after });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update settings." },
      { status: 500 }
    );
  }
}
