import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail, sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { createBrandBoostSchema, updateBrandBoostSchema } from "@/lib/validation";
import { BrandBoostClient, ClientPlan, PaymentTransaction } from "@/types/vault";

function normalizePlans(raw?: Array<{ plan_name: string; description: string; qty: number; unit_price: number }>): ClientPlan[] {
  if (!raw || raw.length === 0) return [];
  return raw.map((p) => {
    const qty = Number(p.qty || 1);
    const unit_price = Number(p.unit_price || 0);
    return {
      plan_name: sanitizeText(p.plan_name, 160),
      description: sanitizeText(p.description || "", 400),
      qty,
      unit_price,
      amount: Number((qty * unit_price).toFixed(2)),
    };
  });
}

export async function POST(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = createBrandBoostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const plans = normalizePlans(d.plans);
  const retainer =
    plans.length > 0 ? plans.reduce((s, p) => s + p.amount, 0) : d.monthly_retainer;

  const row: BrandBoostClient = {
    id: crypto.randomUUID(),
    client_name: sanitizeText(d.client_name, 120),
    business_name: sanitizeText(d.business_name, 160),
    phone: sanitizeOptionalText(d.phone, 30),
    email: d.email ? sanitizeEmail(d.email) : null,
    lead_id: sanitizeOptionalText(d.lead_id, 60),
    plans,
    payments: [],
    monthly_retainer: retainer,
    meta_ad_spend: d.meta_ad_spend,
    google_ad_spend: d.google_ad_spend,
    reels_committed: d.reels_committed,
    reels_delivered: Math.min(d.reels_delivered, d.reels_committed),
    roas: d.roas,
    status: d.status,
    campaign_notes: sanitizeText(d.campaign_notes, 1500),
    created_at: new Date().toISOString(),
  };

  const created = await mutateLocalOrSupabase(
    async (sb) => {
      const { data, error } = await sb.from("brandboost_clients").insert(row).select().single();
      if (error || !data) throw new Error(error?.message || "Insert failed");
      return data as BrandBoostClient;
    },
    (db) => {
      db.brandboost_clients.unshift(row);
      return row;
    }
  );

  await recordAuditLog({
    actor: auth.session.name,
    action: "BRANDBOOST_CLIENT_ADDED",
    target: created.business_name,
    new_value: `Retainer ₹${created.monthly_retainer}/mo | ${created.reels_committed} reels | Plans=${created.plans.length}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, client: created }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = updateBrandBoostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const newPayment: PaymentTransaction | null = d.add_payment
    ? {
        id: crypto.randomUUID(),
        date: sanitizeText(d.add_payment.date, 30),
        method: sanitizeText(d.add_payment.method, 120),
        utr_ref: sanitizeText(d.add_payment.utr_ref || "N/A", 120),
        amount: d.add_payment.amount,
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
      if (d.business_name !== undefined) patch.business_name = sanitizeText(d.business_name, 160);
      if (d.phone !== undefined) patch.phone = sanitizeOptionalText(d.phone, 30);
      if (d.email !== undefined) patch.email = d.email ? sanitizeEmail(d.email) : null;
      if (d.lead_id !== undefined) patch.lead_id = sanitizeOptionalText(d.lead_id, 60);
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
      if (error || !data) return null;
      return data as BrandBoostClient;
    },
    (db) => {
      const row = db.brandboost_clients.find((c) => c.id === d.id);
      if (!row) return null;
      if (d.client_name !== undefined) row.client_name = sanitizeText(d.client_name, 120);
      if (d.business_name !== undefined) row.business_name = sanitizeText(d.business_name, 160);
      if (d.phone !== undefined) row.phone = sanitizeOptionalText(d.phone, 30);
      if (d.email !== undefined) row.email = d.email ? sanitizeEmail(d.email) : null;
      if (d.lead_id !== undefined) row.lead_id = sanitizeOptionalText(d.lead_id, 60);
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

  await recordAuditLog({
    actor: auth.session.name,
    action: newPayment ? "BRANDBOOST_PAYMENT_RECORDED" : "BRANDBOOST_CLIENT_UPDATED",
    target: updated.business_name,
    new_value: newPayment
      ? `₹${newPayment.amount} via ${newPayment.method} (UTR: ${newPayment.utr_ref})`
      : `Reels ${updated.reels_delivered}/${updated.reels_committed} | ROAS ${updated.roas}x | Retainer ₹${updated.monthly_retainer}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, client: updated });
}
