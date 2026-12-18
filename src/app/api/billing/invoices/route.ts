import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail, sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { createInvoiceSchema, updateInvoiceSchema } from "@/lib/validation";
import { Invoice } from "@/types/vault";

export async function POST(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = createInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const items = d.items.map((item) => {
    const amount = Number((item.qty * item.rate).toFixed(2));
    return {
      description: sanitizeText(item.description, 200),
      qty: item.qty,
      rate: item.rate,
      amount,
    };
  });

  const subtotal = Number(items.reduce((s, i) => s + i.amount, 0).toFixed(2));
  const discount = Math.min(d.discount_amount, subtotal);
  const taxable = Math.max(0, subtotal - discount);
  const gstAmount = Number(((taxable * d.gst_rate) / 100).toFixed(2));
  const totalAmount = Number((taxable + gstAmount).toFixed(2));

  const created = await mutateLocalOrSupabase(
    async (sb) => {
      const [{ data: settingsRow }, { count }] = await Promise.all([
        sb.from("app_settings").select("invoice_prefix").eq("id", "default").maybeSingle(),
        sb.from("invoices").select("*", { count: "exact", head: true }),
      ]);
      const prefix = settingsRow?.invoice_prefix || "TK-INV-2026-";
      const seq = (count ?? 100) + 101;
      const insertPayload = {
        id: crypto.randomUUID(),
        invoice_number: `${prefix}${String(seq).padStart(3, "0")}`,
        vertical: d.vertical,
        client_name: sanitizeText(d.client_name, 120),
        business_name: sanitizeText(d.business_name, 160),
        client_email: d.client_email ? sanitizeEmail(d.client_email) : null,
        client_phone: sanitizeOptionalText(d.client_phone, 30),
        client_address: sanitizeOptionalText(d.client_address, 300),
        items,
        subtotal,
        discount_amount: discount,
        gst_rate: d.gst_rate,
        gst_amount: gstAmount,
        total_amount: totalAmount,
        payment_status: d.payment_status,
        due_date: sanitizeText(d.due_date, 30),
        notes: sanitizeText(d.notes, 1000),
      };
      const { data, error } = await sb.from("invoices").insert(insertPayload).select().single();
      if (error || !data) throw new Error(error?.message || "Invoice creation failed");
      return data as Invoice;
    },
    (db) => {
      db.counters.invoice_seq += 1;
      const prefix = db.settings.invoice_prefix || "TK-INV-2026-";
      const num = `${prefix}${String(db.counters.invoice_seq).padStart(3, "0")}`;
      const row: Invoice = {
        id: crypto.randomUUID(),
        invoice_number: num,
        vertical: d.vertical,
        client_name: sanitizeText(d.client_name, 120),
        business_name: sanitizeText(d.business_name, 160),
        client_email: d.client_email ? sanitizeEmail(d.client_email) : null,
        client_phone: sanitizeOptionalText(d.client_phone, 30),
        client_address: sanitizeOptionalText(d.client_address, 300),
        items,
        subtotal,
        discount_amount: discount,
        gst_rate: d.gst_rate,
        gst_amount: gstAmount,
        total_amount: totalAmount,
        payment_status: d.payment_status,
        due_date: sanitizeText(d.due_date, 30),
        notes: sanitizeText(d.notes, 1000),
        created_at: new Date().toISOString(),
      };
      db.invoices.unshift(row);
      return row;
    }
  );

  await recordAuditLog({
    actor: auth.session.name,
    action: "INVOICE_CREATED",
    target: `${created.invoice_number} (${created.business_name})`,
    new_value: `₹${created.total_amount} (${created.payment_status})`,
    ip_address: getClientIp(req.headers),
  });

  const snapshot = await loadVaultSnapshot();
  await dispatchWebPushNotifications(snapshot.push_subscriptions, {
    title: `Invoice Generated: ${created.invoice_number}`,
    body: `${created.business_name} • ₹${created.total_amount.toLocaleString("en-IN")}`,
    url: "/billing",
  });

  return NextResponse.json({ ok: true, invoice: created }, { status: 201 });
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

  const parsed = updateInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const result = await mutateLocalOrSupabase(
    async (sb) => {
      const { data: before } = await sb.from("invoices").select("*").eq("id", d.id).single();
      if (!before) return null;
      const patch: Partial<Invoice> = {};
      if (d.payment_status !== undefined) patch.payment_status = d.payment_status;
      if (d.notes !== undefined) patch.notes = sanitizeText(d.notes, 1000);
      const { data: after, error } = await sb
        .from("invoices")
        .update(patch)
        .eq("id", d.id)
        .select()
        .single();
      if (error || !after) return null;
      return { before: before as Invoice, after: after as Invoice };
    },
    (db) => {
      const row = db.invoices.find((i) => i.id === d.id);
      if (!row) return null;
      const before = { ...row };
      if (d.payment_status !== undefined) row.payment_status = d.payment_status;
      if (d.notes !== undefined) row.notes = sanitizeText(d.notes, 1000);
      return { before, after: row };
    }
  );

  if (!result) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }

  await recordAuditLog({
    actor: auth.session.name,
    action: "INVOICE_UPDATED",
    target: `${result.after.invoice_number} (${result.after.business_name})`,
    old_value: result.before.payment_status,
    new_value: result.after.payment_status,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, invoice: result.after });
}
