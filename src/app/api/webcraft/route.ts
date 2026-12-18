import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail, sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { createWebCraftSchema, updateWebCraftSchema } from "@/lib/validation";
import { ClientPlan, PaymentTransaction, WebCraftClient } from "@/types/vault";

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

  const parsed = createWebCraftSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const plans = normalizePlans(d.plans);
  const computedValue =
    plans.length > 0 ? plans.reduce((s, p) => s + p.amount, 0) : d.project_value;
  const initialPaid = Math.min(d.paid_amount, computedValue);
  const initialPayments: PaymentTransaction[] =
    initialPaid > 0
      ? [
          {
            id: crypto.randomUUID(),
            date: new Date().toISOString().slice(0, 10),
            method: "UPI (Google Pay / PhonePe / Paytm)",
            utr_ref: "INITIAL-ADVANCE",
            amount: initialPaid,
            status: "SUCCESS",
          },
        ]
      : [];

  const row: WebCraftClient = {
    id: crypto.randomUUID(),
    client_name: sanitizeText(d.client_name, 120),
    business_name: sanitizeText(d.business_name, 160),
    phone: sanitizeOptionalText(d.phone, 30),
    email: d.email ? sanitizeEmail(d.email) : null,
    lead_id: sanitizeOptionalText(d.lead_id, 60),
    domain: sanitizeText(d.domain, 160).toLowerCase(),
    tech_stack: sanitizeText(d.tech_stack, 160),
    plans,
    payments: initialPayments,
    project_value: computedValue,
    paid_amount: initialPaid,
    renewal_date: sanitizeText(d.renewal_date, 30),
    hosting_status: d.hosting_status,
    status: d.status,
    created_at: new Date().toISOString(),
  };

  const created = await mutateLocalOrSupabase(
    async (sb) => {
      const { data, error } = await sb.from("webcraft_clients").insert(row).select().single();
      if (error || !data) throw new Error(error?.message || "Insert failed");
      return data as WebCraftClient;
    },
    (db) => {
      db.webcraft_clients.unshift(row);
      return row;
    }
  );

  await recordAuditLog({
    actor: auth.session.name,
    action: "WEBCRAFT_CLIENT_ADDED",
    target: `${created.business_name} (${created.domain})`,
    new_value: `₹${created.project_value} (Paid ₹${created.paid_amount}, Plans=${created.plans.length})`,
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

  const parsed = updateWebCraftSchema.safeParse(body);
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
        .from("webcraft_clients")
        .select("*")
        .eq("id", d.id)
        .single();
      if (getErr || !existing) return null;

      const current = existing as WebCraftClient;
      const patch: Partial<WebCraftClient> = {};
      if (d.client_name !== undefined) patch.client_name = sanitizeText(d.client_name, 120);
      if (d.business_name !== undefined) patch.business_name = sanitizeText(d.business_name, 160);
      if (d.phone !== undefined) patch.phone = sanitizeOptionalText(d.phone, 30);
      if (d.email !== undefined) patch.email = d.email ? sanitizeEmail(d.email) : null;
      if (d.lead_id !== undefined) patch.lead_id = sanitizeOptionalText(d.lead_id, 60);
      if (d.domain !== undefined) patch.domain = sanitizeText(d.domain, 160).toLowerCase();
      if (d.tech_stack !== undefined) patch.tech_stack = sanitizeText(d.tech_stack, 160);
      if (d.plans !== undefined) {
        const cleanPlans = normalizePlans(d.plans);
        patch.plans = cleanPlans;
        if (cleanPlans.length > 0) {
          patch.project_value = cleanPlans.reduce((s, p) => s + p.amount, 0);
        }
      }
      if (d.project_value !== undefined && d.plans === undefined) {
        patch.project_value = d.project_value;
      }
      if (d.paid_amount !== undefined) patch.paid_amount = d.paid_amount;
      if (d.hosting_status !== undefined) patch.hosting_status = d.hosting_status;
      if (d.status !== undefined) patch.status = d.status;
      if (d.renewal_date !== undefined) patch.renewal_date = sanitizeText(d.renewal_date, 30);

      if (newPayment) {
        const nextPayments = [...(Array.isArray(current.payments) ? current.payments : []), newPayment];
        patch.payments = nextPayments;
        const successSum = nextPayments
          .filter((p) => p.status === "SUCCESS")
          .reduce((s, p) => s + Number(p.amount), 0);
        patch.paid_amount = successSum;
      }

      const { data, error } = await sb
        .from("webcraft_clients")
        .update(patch)
        .eq("id", d.id)
        .select()
        .single();
      if (error || !data) return null;
      return data as WebCraftClient;
    },
    (db) => {
      const row = db.webcraft_clients.find((c) => c.id === d.id);
      if (!row) return null;
      if (d.client_name !== undefined) row.client_name = sanitizeText(d.client_name, 120);
      if (d.business_name !== undefined) row.business_name = sanitizeText(d.business_name, 160);
      if (d.phone !== undefined) row.phone = sanitizeOptionalText(d.phone, 30);
      if (d.email !== undefined) row.email = d.email ? sanitizeEmail(d.email) : null;
      if (d.lead_id !== undefined) row.lead_id = sanitizeOptionalText(d.lead_id, 60);
      if (d.domain !== undefined) row.domain = sanitizeText(d.domain, 160).toLowerCase();
      if (d.tech_stack !== undefined) row.tech_stack = sanitizeText(d.tech_stack, 160);
      if (d.plans !== undefined) {
        const cleanPlans = normalizePlans(d.plans);
        row.plans = cleanPlans;
        if (cleanPlans.length > 0) {
          row.project_value = cleanPlans.reduce((s, p) => s + p.amount, 0);
        }
      }
      if (d.project_value !== undefined && d.plans === undefined) {
        row.project_value = d.project_value;
      }
      if (d.paid_amount !== undefined) row.paid_amount = Math.min(d.paid_amount, row.project_value);
      if (d.hosting_status !== undefined) row.hosting_status = d.hosting_status;
      if (d.status !== undefined) row.status = d.status;
      if (d.renewal_date !== undefined) row.renewal_date = sanitizeText(d.renewal_date, 30);

      if (newPayment) {
        row.payments = [...(row.payments || []), newPayment];
        const successSum = row.payments
          .filter((p) => p.status === "SUCCESS")
          .reduce((s, p) => s + Number(p.amount), 0);
        row.paid_amount = successSum;
      }
      return row;
    }
  );

  if (!updated) {
    return NextResponse.json({ error: "WebCraft client not found." }, { status: 404 });
  }

  await recordAuditLog({
    actor: auth.session.name,
    action: newPayment ? "WEBCRAFT_PAYMENT_RECORDED" : "WEBCRAFT_CLIENT_UPDATED",
    target: `${updated.business_name} (${updated.domain})`,
    new_value: newPayment
      ? `₹${newPayment.amount} via ${newPayment.method} (UTR: ${newPayment.utr_ref})`
      : `Paid ₹${updated.paid_amount} / ₹${updated.project_value} | Hosting ${updated.hosting_status}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, client: updated });
}
