import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { createBrandBoostSchema, updateBrandBoostSchema } from "@/lib/validation";
import { BrandBoostClient } from "@/types/vault";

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
  const row: BrandBoostClient = {
    id: crypto.randomUUID(),
    client_name: sanitizeText(d.client_name, 120),
    business_name: sanitizeText(d.business_name, 160),
    monthly_retainer: d.monthly_retainer,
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
    new_value: `Retainer ₹${created.monthly_retainer}/mo | ${created.reels_committed} reels`,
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
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const updated = await mutateLocalOrSupabase(
    async (sb) => {
      const patch: Partial<BrandBoostClient> = {};
      if (d.monthly_retainer !== undefined) patch.monthly_retainer = d.monthly_retainer;
      if (d.meta_ad_spend !== undefined) patch.meta_ad_spend = d.meta_ad_spend;
      if (d.google_ad_spend !== undefined) patch.google_ad_spend = d.google_ad_spend;
      if (d.reels_committed !== undefined) patch.reels_committed = d.reels_committed;
      if (d.reels_delivered !== undefined) patch.reels_delivered = d.reels_delivered;
      if (d.roas !== undefined) patch.roas = d.roas;
      if (d.status !== undefined) patch.status = d.status;
      if (d.campaign_notes !== undefined) patch.campaign_notes = sanitizeText(d.campaign_notes, 1500);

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
      if (d.monthly_retainer !== undefined) row.monthly_retainer = d.monthly_retainer;
      if (d.meta_ad_spend !== undefined) row.meta_ad_spend = d.meta_ad_spend;
      if (d.google_ad_spend !== undefined) row.google_ad_spend = d.google_ad_spend;
      if (d.reels_committed !== undefined) row.reels_committed = d.reels_committed;
      if (d.reels_delivered !== undefined) row.reels_delivered = d.reels_delivered;
      if (d.roas !== undefined) row.roas = d.roas;
      if (d.status !== undefined) row.status = d.status;
      if (d.campaign_notes !== undefined) row.campaign_notes = sanitizeText(d.campaign_notes, 1500);
      return row;
    }
  );

  if (!updated) {
    return NextResponse.json({ error: "BrandBoost client not found." }, { status: 404 });
  }

  await recordAuditLog({
    actor: auth.session.name,
    action: "BRANDBOOST_CLIENT_UPDATED",
    target: updated.business_name,
    new_value: `Reels ${updated.reels_delivered}/${updated.reels_committed} | ROAS ${updated.roas}x | Meta ₹${updated.meta_ad_spend} | Google ₹${updated.google_ad_spend}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, client: updated });
}
