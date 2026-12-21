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
import { createWebCraftSchema, updateWebCraftSchema } from "@/lib/validation";
import { ClientPlan, PaymentTransaction, WebCraftClient } from "@/types/vault";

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
    const auth = await requireVaultRoles(["super_admin", "manager"], "managing WebCraft clients");
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createWebCraftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodIssues(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const cleanClientName = sanitizeText(d.client_name, 120);
    const cleanBusinessName = sanitizeText(d.business_name || "", 160) || cleanClientName;
    const cleanDomain =
      sanitizeText(d.domain || "", 160)
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, "")
        .toLowerCase() || "nil";
    const cleanTechStack = sanitizeText(d.tech_stack || "", 160) || "Next.js + Tailwind + Supabase";
    const cleanLeadId =
      d.lead_id && d.lead_id.trim().toUpperCase() !== "NIL"
        ? sanitizeOptionalText(d.lead_id, 60)
        : null;

    const plans = normalizePlans(d.plans);
    const planTotal = plans.reduce((s, p) => s + p.amount, 0);
    const safeProjectValue =
      plans.length > 0 ? planTotal : Number.isFinite(d.project_value) ? d.project_value : 0;
    const rawPaid = Number.isFinite(d.paid_amount) ? Math.max(0, d.paid_amount) : 0;
    const initialPaid = safeProjectValue > 0 ? Math.min(rawPaid, safeProjectValue) : rawPaid;

    const todayIso = normalizeDateToIso(null, 0, false) as string;
    const renewalDateIso = normalizeDateToIso(d.renewal_date, 365, false) as string;

    const initialPayments: PaymentTransaction[] =
      initialPaid > 0
        ? [
            {
              id: crypto.randomUUID(),
              date: todayIso,
              method: "UPI (Google Pay / PhonePe / Paytm)",
              utr_ref: "INITIAL-ADVANCE",
              amount: initialPaid,
              status: "SUCCESS",
            },
          ]
        : [];

    const row: WebCraftClient = {
      id: crypto.randomUUID(),
      client_name: cleanClientName,
      business_name: cleanBusinessName,
      phone: sanitizeOptionalText(d.phone, 40),
      email: d.email ? sanitizeEmail(d.email) : null,
      lead_id: cleanLeadId,
      domain: cleanDomain,
      tech_stack: cleanTechStack,
      plans,
      payments: initialPayments,
      project_value: safeProjectValue,
      paid_amount: initialPaid,
      renewal_date: renewalDateIso,
      hosting_status: d.hosting_status,
      status: d.status,
      created_at: new Date().toISOString(),
    };

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb.from("webcraft_clients").insert(row).select().single();
        if (error || !data) {
          throw new Error(error?.message || "Database insert failed for webcraft_clients.");
        }
        return data as WebCraftClient;
      },
      (db) => {
        db.webcraft_clients.unshift(row);
        return row;
      }
    );

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: "WEBCRAFT_CLIENT_ADDED",
        target: `${created.business_name} (${created.domain})`,
        new_value: `₹${created.project_value} (Paid ₹${created.paid_amount}, Plans=${created.plans?.length ?? 0})`,
        ip_address: getClientIp(req.headers),
      });
    } catch (auditErr) {
      console.error("[WEBCRAFT_POST_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, client: created }, { status: 201 });
  } catch (err) {
    console.error("[WEBCRAFT_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save WebCraft client." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireVaultRoles(["super_admin", "manager"], "managing WebCraft clients");
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateWebCraftSchema.safeParse(body);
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
          .from("webcraft_clients")
          .select("*")
          .eq("id", d.id)
          .single();
        if (getErr || !existing) return null;

        const current = existing as WebCraftClient;
        const patch: Partial<WebCraftClient> = {};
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
        if (d.domain !== undefined) {
          patch.domain =
            sanitizeText(d.domain, 160)
              .replace(/^https?:\/\//i, "")
              .replace(/\/.*$/, "")
              .toLowerCase() || "nil";
        }
        if (d.tech_stack !== undefined) {
          patch.tech_stack = sanitizeText(d.tech_stack, 160) || "Next.js + Tailwind + Supabase";
        }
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
        if (d.renewal_date !== undefined) {
          patch.renewal_date = normalizeDateToIso(d.renewal_date, 365, false) as string;
        }

        if (newPayment) {
          const nextPayments = [
            ...(Array.isArray(current.payments) ? current.payments : []),
            newPayment,
          ];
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
        if (error) {
          throw new Error(error.message || "Failed to update WebCraft client.");
        }
        if (!data) return null;
        return data as WebCraftClient;
      },
      (db) => {
        const row = db.webcraft_clients.find((c) => c.id === d.id);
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
        if (d.domain !== undefined) {
          row.domain =
            sanitizeText(d.domain, 160)
              .replace(/^https?:\/\//i, "")
              .replace(/\/.*$/, "")
              .toLowerCase() || "nil";
        }
        if (d.tech_stack !== undefined) {
          row.tech_stack = sanitizeText(d.tech_stack, 160) || "Next.js + Tailwind + Supabase";
        }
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
        if (d.paid_amount !== undefined) row.paid_amount = d.paid_amount;
        if (d.hosting_status !== undefined) row.hosting_status = d.hosting_status;
        if (d.status !== undefined) row.status = d.status;
        if (d.renewal_date !== undefined) {
          row.renewal_date = normalizeDateToIso(d.renewal_date, 365, false) as string;
        }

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

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: newPayment ? "WEBCRAFT_PAYMENT_RECORDED" : "WEBCRAFT_CLIENT_UPDATED",
        target: `${updated.business_name} (${updated.domain})`,
        new_value: newPayment
          ? `₹${newPayment.amount} via ${newPayment.method} (UTR: ${newPayment.utr_ref})`
          : `Paid ₹${updated.paid_amount} / ₹${updated.project_value} | Hosting ${updated.hosting_status}`,
        ip_address: getClientIp(req.headers),
      });
    } catch (auditErr) {
      console.error("[WEBCRAFT_PATCH_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, client: updated });
  } catch (err) {
    console.error("[WEBCRAFT_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update WebCraft client." },
      { status: 500 }
    );
  }
}
