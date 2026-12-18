import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { createWebCraftSchema, updateWebCraftSchema } from "@/lib/validation";
import { WebCraftClient } from "@/types/vault";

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
  const row: WebCraftClient = {
    id: crypto.randomUUID(),
    client_name: sanitizeText(d.client_name, 120),
    business_name: sanitizeText(d.business_name, 160),
    domain: sanitizeText(d.domain, 160).toLowerCase(),
    tech_stack: sanitizeText(d.tech_stack, 160),
    project_value: d.project_value,
    paid_amount: Math.min(d.paid_amount, d.project_value),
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
    new_value: `₹${created.project_value} (Paid ₹${created.paid_amount})`,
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
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const updated = await mutateLocalOrSupabase(
    async (sb) => {
      const patch: Partial<WebCraftClient> = {};
      if (d.paid_amount !== undefined) patch.paid_amount = d.paid_amount;
      if (d.hosting_status !== undefined) patch.hosting_status = d.hosting_status;
      if (d.status !== undefined) patch.status = d.status;
      if (d.renewal_date !== undefined) patch.renewal_date = sanitizeText(d.renewal_date, 30);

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
      if (d.paid_amount !== undefined) row.paid_amount = Math.min(d.paid_amount, row.project_value);
      if (d.hosting_status !== undefined) row.hosting_status = d.hosting_status;
      if (d.status !== undefined) row.status = d.status;
      if (d.renewal_date !== undefined) row.renewal_date = sanitizeText(d.renewal_date, 30);
      return row;
    }
  );

  if (!updated) {
    return NextResponse.json({ error: "WebCraft client not found." }, { status: 404 });
  }

  await recordAuditLog({
    actor: auth.session.name,
    action: "WEBCRAFT_CLIENT_UPDATED",
    target: `${updated.business_name} (${updated.domain})`,
    new_value: `Paid ₹${updated.paid_amount} | Hosting ${updated.hosting_status} | Status ${updated.status}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, client: updated });
}
