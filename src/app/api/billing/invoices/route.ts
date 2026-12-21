import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import {
  normalizeDateToIso,
  sanitizeEmail,
  sanitizeOptionalText,
  sanitizeText,
} from "@/lib/sanitize";
import { createInvoiceSchema, updateInvoiceSchema } from "@/lib/validation";
import { Invoice, PaymentTransaction } from "@/types/vault";

function formatZodIssues(err: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } }): string {
  const flat = err.flatten().fieldErrors;
  const messages = Object.entries(flat)
    .flatMap(([field, msgs]) => (msgs && msgs.length ? [`${field}: ${msgs[0]}`] : []));
  return messages.length > 0 ? messages.join(" | ") : "Validation failed.";
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(["super_admin", "manager"], "creating invoices");
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createInvoiceSchema.safeParse(body);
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

    const items = d.items.map((item) => {
      const qty = Number.isFinite(Number(item.qty)) && Number(item.qty) > 0 ? Number(item.qty) : 1;
      const rate = Number.isFinite(Number(item.rate)) && Number(item.rate) >= 0 ? Number(item.rate) : 0;
      const amount = Number((qty * rate).toFixed(2));
      return {
        service: item.service ? sanitizeText(item.service, 160) : undefined,
        description: sanitizeText(item.description, 300),
        qty,
        rate,
        amount,
      };
    });

    const payments: PaymentTransaction[] = (d.payments || []).map((p) => ({
      id: crypto.randomUUID(),
      date: normalizeDateToIso(p.date, 0, false) as string,
      method: sanitizeText(p.method || "UPI", 120),
      utr_ref: sanitizeText(p.utr_ref || "N/A", 120) || "N/A",
      amount: Number(p.amount),
      status: p.status,
    }));

    const subtotal = Number(items.reduce((s, i) => s + i.amount, 0).toFixed(2));
    const discount = Math.min(Number(d.discount_amount || 0), subtotal);
    const taxable = Math.max(0, subtotal - discount);
    const gstAmount = Number(((taxable * Number(d.gst_rate || 0)) / 100).toFixed(2));
    const totalAmount = Number((taxable + gstAmount).toFixed(2));
    const invoiceDate = normalizeDateToIso(d.invoice_date, 0, false) as string;
    const dueDate = normalizeDateToIso(d.due_date, 7, false) as string;

    const paidFromTx = payments
      .filter((p) => p.status === "SUCCESS")
      .reduce((s, p) => s + Number(p.amount), 0);
    const derivedStatus: Invoice["payment_status"] =
      payments.length > 0
        ? paidFromTx >= totalAmount && totalAmount > 0
          ? "paid"
          : paidFromTx > 0
            ? "partial"
            : d.payment_status
        : d.payment_status;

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
          client_name: cleanClientName,
          business_name: cleanBusinessName,
          client_email: d.client_email ? sanitizeEmail(d.client_email) : null,
          client_phone: sanitizeOptionalText(d.client_phone, 40),
          client_address: sanitizeOptionalText(d.client_address, 300),
          lead_id: cleanLeadId,
          invoice_date: invoiceDate,
          items,
          payments,
          subtotal,
          discount_amount: discount,
          gst_rate: d.gst_rate,
          gst_amount: gstAmount,
          total_amount: totalAmount,
          payment_status: derivedStatus,
          due_date: dueDate,
          prepared_by: `${auth.session.name}, ${auth.session.designation}`,
          notes: sanitizeText(d.notes || "", 1000),
        };
        const { data, error } = await sb.from("invoices").insert(insertPayload).select().single();
        if (error || !data) {
          throw new Error(error?.message || "Invoice creation failed in database.");
        }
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
          client_name: cleanClientName,
          business_name: cleanBusinessName,
          client_email: d.client_email ? sanitizeEmail(d.client_email) : null,
          client_phone: sanitizeOptionalText(d.client_phone, 40),
          client_address: sanitizeOptionalText(d.client_address, 300),
          lead_id: cleanLeadId,
          invoice_date: invoiceDate,
          items,
          payments,
          subtotal,
          discount_amount: discount,
          gst_rate: d.gst_rate,
          gst_amount: gstAmount,
          total_amount: totalAmount,
          payment_status: derivedStatus,
          due_date: dueDate,
          prepared_by: `${auth.session.name}, ${auth.session.designation}`,
          notes: sanitizeText(d.notes || "", 1000),
          created_at: new Date().toISOString(),
        };
        db.invoices.unshift(row);
        return row;
      }
    );

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: "INVOICE_CREATED",
        target: `${created.invoice_number} (${created.business_name})`,
        new_value: `₹${created.total_amount} (${created.payment_status})`,
        ip_address: getClientIp(req.headers),
      });
    } catch (auditErr) {
      console.error("[INVOICE_POST_AUDIT_ERROR]", auditErr);
    }

    try {
      const snapshot = await loadVaultSnapshot();
      await dispatchWebPushNotifications(snapshot.push_subscriptions, {
        title: `Invoice Generated: ${created.invoice_number}`,
        body: `${created.business_name} • ₹${created.total_amount.toLocaleString("en-IN")}`,
        url: "/billing",
      });
    } catch (pushErr) {
      console.error("[INVOICE_POST_PUSH_ERROR]", pushErr);
    }

    return NextResponse.json({ ok: true, invoice: created }, { status: 201 });
  } catch (err) {
    console.error("[INVOICE_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create invoice." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "updating or settling invoices"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateInvoiceSchema.safeParse(body);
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

    const result = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: before } = await sb.from("invoices").select("*").eq("id", d.id).single();
        if (!before) return null;
        const invBefore = before as Invoice;
        const patch: Partial<Invoice> = {};
        if (d.payment_status !== undefined) patch.payment_status = d.payment_status;
        if (d.notes !== undefined) patch.notes = sanitizeText(d.notes, 1000);
        if (newPayment) {
          const nextPayments = [
            ...(Array.isArray(invBefore.payments) ? invBefore.payments : []),
            newPayment,
          ];
          patch.payments = nextPayments;
          const paidSum = nextPayments
            .filter((p) => p.status === "SUCCESS")
            .reduce((s, p) => s + Number(p.amount), 0);
          patch.payment_status =
            paidSum >= invBefore.total_amount ? "paid" : paidSum > 0 ? "partial" : "unpaid";
        }
        const { data: after, error } = await sb
          .from("invoices")
          .update(patch)
          .eq("id", d.id)
          .select()
          .single();
        if (error) {
          throw new Error(error.message || "Failed to update invoice.");
        }
        if (!after) return null;
        return { before: invBefore, after: after as Invoice };
      },
      (db) => {
        const row = db.invoices.find((i) => i.id === d.id);
        if (!row) return null;
        const before = { ...row };
        if (d.payment_status !== undefined) row.payment_status = d.payment_status;
        if (d.notes !== undefined) row.notes = sanitizeText(d.notes, 1000);
        if (newPayment) {
          row.payments = [...(row.payments || []), newPayment];
          const paidSum = row.payments
            .filter((p) => p.status === "SUCCESS")
            .reduce((s, p) => s + Number(p.amount), 0);
          row.payment_status =
            paidSum >= row.total_amount ? "paid" : paidSum > 0 ? "partial" : "unpaid";
        }
        return { before, after: row };
      }
    );

    if (!result) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: newPayment ? "INVOICE_PAYMENT_RECORDED" : "INVOICE_UPDATED",
        target: `${result.after.invoice_number} (${result.after.business_name})`,
        old_value: result.before.payment_status,
        new_value: newPayment
          ? `₹${newPayment.amount} (${newPayment.utr_ref}) -> ${result.after.payment_status}`
          : result.after.payment_status,
        ip_address: getClientIp(req.headers),
      });
    } catch (auditErr) {
      console.error("[INVOICE_PATCH_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, invoice: result.after });
  } catch (err) {
    console.error("[INVOICE_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update invoice." },
      { status: 500 }
    );
  }
}
