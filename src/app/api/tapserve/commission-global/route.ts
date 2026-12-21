import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { globalCommissionSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const auth = await requireVaultRoles(["super_admin"], "updating global TapServe commission");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = globalCommissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid commission rate." }, { status: 400 });
  }

  const rate = Number(parsed.data.global_commission_rate.toFixed(2));
  const applyExisting = parsed.data.apply_to_existing;
  const ip = getClientIp(req.headers);

  const outcome = await mutateLocalOrSupabase(
    async (sb) => {
      const { data: current } = await sb
        .from("app_settings")
        .select("global_commission_rate")
        .eq("id", "default")
        .single();
      const oldRate = current?.global_commission_rate ?? 3.0;

      await sb
        .from("app_settings")
        .update({ global_commission_rate: rate, updated_at: new Date().toISOString() })
        .eq("id", "default");

      if (applyExisting) {
        await sb.from("properties").update({ commission_rate: rate }).neq("id", "00000000-0000-0000-0000-000000000000");
      }

      return { oldRate, newRate: rate };
    },
    (db) => {
      const oldRate = db.settings.global_commission_rate;
      db.settings.global_commission_rate = rate;
      db.settings.updated_at = new Date().toISOString();
      if (applyExisting) {
        db.properties = db.properties.map((p) => ({ ...p, commission_rate: rate }));
      }
      return { oldRate, newRate: rate };
    }
  );

  await recordAuditLog({
    actor: auth.session.name,
    action: "GLOBAL_COMMISSION_UPDATED",
    target: applyExisting
      ? "Global Default + All Properties"
      : "Global Default Commission",
    old_value: `${outcome.oldRate}%`,
    new_value: `${outcome.newRate}%`,
    ip_address: ip,
  });

  return NextResponse.json({ ok: true, ...outcome, apply_to_existing: applyExisting });
}
