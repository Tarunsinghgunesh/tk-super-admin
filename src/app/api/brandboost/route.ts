import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import {
  normalizeDateToIso,
  sanitizeEmail,
  sanitizeOptionalText,
  sanitizeText,
} from "@/lib/sanitize";
import { createBrandBoostSchema, updateBrandBoostSchema } from "@/lib/validation";
import { BrandBoostClient, ClientPlan, PaymentTransaction } from "@/types/vault";

function normalizePlans(
  raw?: Array<{ plan_name: string; description?: string; qty: number; unit_price: number }>
): ClientPlan[] {
  if (!raw || raw.length === 0) return [];
  return raw.map((p) => {
    const qty = Number.isFinite(Number(p.qty)) && Number(p.qty) > 0 ? Number(p.qty) : 1;
    const unit_price =
      Number.isFinite(Number(p.unit_price)) && Number(p.unit_price) >= 0 ? Number(p.unit_price) : 0;
    return {
      plan_name: sanitizeText(p.plan_name || "Custom Service", 160) || "Custom Service",
      description: sanitizeText(p.description || "", 400),
      qty,
      unit_price,
      amount: Number((qty * unit_price).toFixed(2)),
    };
  });
}

function formatZodIssues(err: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } }): string {
  const flat = err.flatten().fieldErrors;
  const messages = Object.entries(flat)
    .flatMap(([field, msgs]) => (msgs && msgs.length ? [`${field}: ${msgs[0]}`] : []));
  return messages.length > 0 ? messages.join(" | ") : "Validation failed.";
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(["super_admin", "manager"], "managing BrandBoost clients");
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createBrandBoostSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodIssues(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const cleanClientName = sanitizeText(d.client_name, 120);
    const cleanBusinessName = sanitizeText(d.business_name || "", 160) || cleanClientName;
    const cleanLeadId =
      d.lead_id && d.lead_id.trim().toUpperCase() !== "NIL"
        ? sanitizeOptionalText(d.lead_id, 60)
        : null;

    const plans = normalizePlans(d.plans);
    const retainer =
      plans.length > 0
        ? plans.reduce((s, p) => s + p.amount, 0)
        : Number.isFinite(d.monthly_retainer)
          ? d.monthly_retainer
          : 0;

    const row: BrandBoostClient = {
      id: crypto.randomUUID(),
      client_name: cleanClientName,
      business_name: cleanBusinessName,
      phone: sanitizeOptionalText(d.phone, 40),
      email: d.email ? sanitizeEmail(d.email) : null,
      lead_id: cleanLeadId,
      plans,
      payments: [],
      monthly_retainer: retainer,
      meta_ad_spend: d.meta_ad_spend,
      google_ad_spend: d.google_ad_spend,
      reels_committed: d.reels_committed,
      reels_delivered: Math.min(d.reels_delivered, d.reels_committed),
      roas: d.roas,
      status: d.status,
      campaign_notes: sanitizeText(d.campaign_notes || "", 1500),
      created_at: new Date().toISOString(),
    };

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb.from("brandboost_clients").insert(row).select().single();
        if (error || !data) {
          throw new Error(error?.message || "Database insert failed for brandboost_clients.");
        }
        return data as BrandBoostClient;
      },
      (db) => {
        db.brandboost_clients.unshift(row);
        return row;
      }
    );

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: "BRANDBOOST_CLIENT_ADDED",
        target: created.business_name,
        new_value: `Retainer ₹${created.monthly_retainer}/mo | ${created.reels_committed} reels | Plans=${created.plans?.length ?? 0}`,
        ip_address: getClientIp(req.headers),
      });
    } catch (auditErr) {
      console.error("[BRANDBOOST_POST_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, client: created }, { status: 201 });
  } catch (err) {
    console.error("[BRANDBOOST_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save BrandBoost client." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireVaultRoles(["super_admin", "manager"], "managing BrandBoost clients");
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateBrandBoostSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodIssues(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const newPayment: PaymentTransaction | null = d.add_payment
      ? {
          id: crypto.randomUUID(),
          date: normalizeDateToIso(d.add_payment.date, 0, false) as string,
          method: sanitizeText(d.add_payment.method || "UPI", 120),
          utr_ref: sanitizeText(d.add_payment.utr_ref || "N/A", 120) || "N/A",
          amount: Number(d.add_payment.amount),
          status: d.add_payment.status,
        }
      : null;

    const updated = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: existing, error: getErr } = await sb
          .from("brandboost_clients")
          .select("*")
          .eq("id", d.id)
          .single();
        if (getErr || !existing) return null;

        const current = existing as BrandBoostClient;
        const patch: Partial<BrandBoostClient> = {};
        if (d.client_name !== undefined) patch.client_name = sanitizeText(d.client_name, 120);
        if (d.business_name !== undefined) {
          patch.business_name =
            sanitizeText(d.business_name, 160) || patch.client_name || current.client_name;
        }
        if (d.phone !== undefined) patch.phone = sanitizeOptionalText(d.phone, 40);
        if (d.email !== undefined) patch.email = d.email ? sanitizeEmail(d.email) : null;
        if (d.lead_id !== undefined) {
          patch.lead_id =
            d.lead_id && d.lead_id.trim().toUpperCase() !== "NIL"
              ? sanitizeOptionalText(d.lead_id, 60)
              : null;
        }
        if (d.plans !== undefined) {
          const cleanPlans = normalizePlans(d.plans);
          patch.plans = cleanPlans;
          if (cleanPlans.length > 0) {
            patch.monthly_retainer = cleanPlans.reduce((s, p) => s + p.amount, 0);
          }
        }
        if (d.monthly_retainer !== undefined && d.plans === undefined) {
          patch.monthly_retainer = d.monthly_retainer;
        }
        if (d.meta_ad_spend !== undefined) patch.meta_ad_spend = d.meta_ad_spend;
        if (d.google_ad_spend !== undefined) patch.google_ad_spend = d.google_ad_spend;
        if (d.reels_committed !== undefined) patch.reels_committed = d.reels_committed;
        if (d.reels_delivered !== undefined) patch.reels_delivered = d.reels_delivered;
        if (d.roas !== undefined) patch.roas = d.roas;
        if (d.status !== undefined) patch.status = d.status;
        if (d.campaign_notes !== undefined) patch.campaign_notes = sanitizeText(d.campaign_notes, 1500);

        if (newPayment) {
          patch.payments = [...(Array.isArray(current.payments) ? current.payments : []), newPayment];
        }

        const { data, error } = await sb
          .from("brandboost_clients")
          .update(patch)
          .eq("id", d.id)
          .select()
          .single();
        if (error) {
          throw new Error(error.message || "Failed to update BrandBoost client.");
        }
        if (!data) return null;
        return data as BrandBoostClient;
      },
      (db) => {
        const row = db.brandboost_clients.find((c) => c.id === d.id);
        if (!row) return null;
        if (d.client_name !== undefined) row.client_name = sanitizeText(d.client_name, 120);
        if (d.business_name !== undefined) {
          row.business_name = sanitizeText(d.business_name, 160) || row.client_name;
        }
        if (d.phone !== undefined) row.phone = sanitizeOptionalText(d.phone, 40);
        if (d.email !== undefined) row.email = d.email ? sanitizeEmail(d.email) : null;
        if (d.lead_id !== undefined) {
          row.lead_id =
            d.lead_id && d.lead_id.trim().toUpperCase() !== "NIL"
              ? sanitizeOptionalText(d.lead_id, 60)
              : null;
        }
        if (d.plans !== undefined) {
          const cleanPlans = normalizePlans(d.plans);
          row.plans = cleanPlans;
          if (cleanPlans.length > 0) {
            row.monthly_retainer = cleanPlans.reduce((s, p) => s + p.amount, 0);
          }
        }
        if (d.monthly_retainer !== undefined && d.plans === undefined) {
          row.monthly_retainer = d.monthly_retainer;
        }
        if (d.meta_ad_spend !== undefined) row.meta_ad_spend = d.meta_ad_spend;
        if (d.google_ad_spend !== undefined) row.google_ad_spend = d.google_ad_spend;
        if (d.reels_committed !== undefined) row.reels_committed = d.reels_committed;
        if (d.reels_delivered !== undefined) row.reels_delivered = d.reels_delivered;
        if (d.roas !== undefined) row.roas = d.roas;
        if (d.status !== undefined) row.status = d.status;
        if (d.campaign_notes !== undefined) row.campaign_notes = sanitizeText(d.campaign_notes, 1500);
        if (newPayment) {
          row.payments = [...(row.payments || []), newPayment];
        }
        return row;
      }
    );

    if (!updated) {
      return NextResponse.json({ error: "BrandBoost client not found." }, { status: 404 });
    }

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: newPayment ? "BRANDBOOST_PAYMENT_RECORDED" : "BRANDBOOST_CLIENT_UPDATED",
        target: updated.business_name,
        new_value: newPayment
          ? `₹${newPayment.amount} via ${newPayment.method} (UTR: ${newPayment.utr_ref})`
          : `Reels ${updated.reels_delivered}/${updated.reels_committed} | ROAS ${updated.roas}x | Retainer ₹${updated.monthly_retainer}`,
        ip_address: getClientIp(req.headers),
      });
    } catch (auditErr) {
      console.error("[BRANDBOOST_PATCH_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, client: updated });
  } catch (err) {
    console.error("[BRANDBOOST_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update BrandBoost client." },
      { status: 500 }
    );
  }
}
