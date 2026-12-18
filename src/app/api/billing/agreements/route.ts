import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail, sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { createAgreementSchema, updateAgreementSchema } from "@/lib/validation";
import { Agreement } from "@/types/vault";

export async function POST(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = createAgreementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const cleanScope = d.scope_items.map((s) => sanitizeText(s, 300)).filter(Boolean);

  const created = await mutateLocalOrSupabase(
    async (sb) => {
      const [{ data: settingsRow }, { count }] = await Promise.all([
        sb.from("app_settings").select("agreement_prefix").eq("id", "default").maybeSingle(),
        sb.from("agreements").select("*", { count: "exact", head: true }),
      ]);
      const prefix = settingsRow?.agreement_prefix || "TK-AGR-2026-";
      const seq = (count ?? 100) + 101;
      const insertPayload = {
        id: crypto.randomUUID(),
        agreement_number: `${prefix}${String(seq).padStart(3, "0")}`,
        vertical: d.vertical,
        client_name: sanitizeText(d.client_name, 120),
        business_name: sanitizeText(d.business_name, 160),
        client_email: d.client_email ? sanitizeEmail(d.client_email) : null,
        client_phone: sanitizeOptionalText(d.client_phone, 30),
        client_address: sanitizeOptionalText(d.client_address, 300),
        title: sanitizeText(d.title, 200),
        scope_items: cleanScope,
        contract_value: d.contract_value,
        gst_applicable: d.gst_applicable,
        discount_amount: d.discount_amount,
        effective_date: sanitizeText(d.effective_date, 30),
        end_date: sanitizeOptionalText(d.end_date, 30),
        status: d.status,
        terms: sanitizeText(d.terms, 3000),
      };
      const { data, error } = await sb
        .from("agreements")
        .insert(insertPayload)
        .select()
        .single();
      if (error || !data) throw new Error(error?.message || "Agreement creation failed");
      return data as Agreement;
    },
    (db) => {
      db.counters.agreement_seq += 1;
      const prefix = db.settings.agreement_prefix || "TK-AGR-2026-";
      const num = `${prefix}${String(db.counters.agreement_seq).padStart(3, "0")}`;
      const row: Agreement = {
        id: crypto.randomUUID(),
        agreement_number: num,
        vertical: d.vertical,
        client_name: sanitizeText(d.client_name, 120),
        business_name: sanitizeText(d.business_name, 160),
        client_email: d.client_email ? sanitizeEmail(d.client_email) : null,
        client_phone: sanitizeOptionalText(d.client_phone, 30),
        client_address: sanitizeOptionalText(d.client_address, 300),
        title: sanitizeText(d.title, 200),
        scope_items: cleanScope,
        contract_value: d.contract_value,
        gst_applicable: d.gst_applicable,
        discount_amount: d.discount_amount,
        effective_date: sanitizeText(d.effective_date, 30),
        end_date: sanitizeOptionalText(d.end_date, 30),
        status: d.status,
        terms: sanitizeText(d.terms, 3000),
        created_at: new Date().toISOString(),
      };
      db.agreements.unshift(row);
      return row;
    }
  );

  await recordAuditLog({
    actor: auth.session.name,
    action: "AGREEMENT_CREATED",
    target: `${created.agreement_number} (${created.business_name})`,
    new_value: `${created.title} | ₹${created.contract_value}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, agreement: created }, { status: 201 });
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

  const parsed = updateAgreementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const result = await mutateLocalOrSupabase(
    async (sb) => {
      const { data: before } = await sb.from("agreements").select("*").eq("id", d.id).single();
      if (!before) return null;
      const patch: Partial<Agreement> = {};
      if (d.status !== undefined) patch.status = d.status;
      if (d.terms !== undefined) patch.terms = sanitizeText(d.terms, 3000);
      const { data: after, error } = await sb
        .from("agreements")
        .update(patch)
        .eq("id", d.id)
        .select()
        .single();
      if (error || !after) return null;
      return { before: before as Agreement, after: after as Agreement };
    },
    (db) => {
      const row = db.agreements.find((a) => a.id === d.id);
      if (!row) return null;
      const before = { ...row };
      if (d.status !== undefined) row.status = d.status;
      if (d.terms !== undefined) row.terms = sanitizeText(d.terms, 3000);
      return { before, after: row };
    }
  );

  if (!result) {
    return NextResponse.json({ error: "Agreement not found." }, { status: 404 });
  }

  await recordAuditLog({
    actor: auth.session.name,
    action: "AGREEMENT_UPDATED",
    target: `${result.after.agreement_number} (${result.after.business_name})`,
    old_value: result.before.status,
    new_value: result.after.status,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, agreement: result.after });
}
