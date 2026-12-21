import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail, sanitizeOptionalText, sanitizeText, sanitizeUrl } from "@/lib/sanitize";
import { createPropertySchema, updatePropertySchema } from "@/lib/validation";
import { ClientPlan, Property } from "@/types/vault";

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

export async function GET() {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "manager"],
      "managing TapServe properties"
    );
    if (!auth.ok) return auth.response;
    const db = await loadVaultSnapshot();
    return NextResponse.json({
      properties: db.properties,
      ledger: db.tapserve_ledger,
      qr_scans: db.qr_scans,
      global_commission_rate: db.settings.global_commission_rate,
    });
  } catch (err) {
    console.error("[TAPSERVE_PROPS_GET_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load properties." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "manager"],
      "managing TapServe properties"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createPropertySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodIssues(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ip = getClientIp(req.headers);
    const input = parsed.data;
    const cleanName = sanitizeText(input.name, 120);
    const cleanCity = sanitizeText(input.city || "Bharatpur", 80) || "Bharatpur";
    const cityPrefix = cleanCity.replace(/[^a-zA-Z]/g, "").slice(0, 3).toUpperCase() || "IND";
    const namePrefix = cleanName.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "PROP";
    const randHex = crypto.randomBytes(2).toString("hex").toUpperCase();
    const syncCode = `SYNC-${namePrefix}-${randHex}`;

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { count } = await sb.from("properties").select("*", { count: "exact", head: true });
        const seq = (count ?? 100) + 101;
        const propertyCode = `TS-${cityPrefix}-${seq}`;
        const row: Property = {
          id: crypto.randomUUID(),
          name: cleanName,
          city: cleanCity,
          property_code: propertyCode,
          sync_code: syncCode,
          commission_rate: Number(input.commission_rate.toFixed(2)),
          status: input.status,
          suspension_reason: null,
          upi_id: sanitizeOptionalText(input.upi_id, 120),
          contact_phone: sanitizeOptionalText(input.contact_phone, 40),
          contact_email: input.contact_email ? sanitizeEmail(input.contact_email) : null,
          base_url: input.base_url ? sanitizeUrl(input.base_url) : "https://tapserve.tkwebsolutions.in",
          room_range: sanitizeText(input.room_range || "101-110", 80) || "101-110",
          table_range: sanitizeText(input.table_range || "T01-T06", 80) || "T01-T06",
          plans: normalizePlans(input.plans),
          created_at: new Date().toISOString(),
        };
        const { data, error } = await sb.from("properties").insert(row).select().single();
        if (error || !data) throw new Error(error?.message || "Failed to create property");
        return data as Property;
      },
      (db) => {
        db.counters.property_seq += 1;
        const propertyCode = `TS-${cityPrefix}-${db.counters.property_seq}`;
        const row: Property = {
          id: crypto.randomUUID(),
          name: cleanName,
          city: cleanCity,
          property_code: propertyCode,
          sync_code: syncCode,
          commission_rate: Number(input.commission_rate.toFixed(2)),
          status: input.status,
          suspension_reason: null,
          upi_id: sanitizeOptionalText(input.upi_id, 120),
          contact_phone: sanitizeOptionalText(input.contact_phone, 40),
          contact_email: input.contact_email ? sanitizeEmail(input.contact_email) : null,
          base_url: input.base_url ? sanitizeUrl(input.base_url) : "https://tapserve.tkwebsolutions.in",
          room_range: sanitizeText(input.room_range || "101-110", 80) || "101-110",
          table_range: sanitizeText(input.table_range || "T01-T06", 80) || "T01-T06",
          plans: normalizePlans(input.plans),
          created_at: new Date().toISOString(),
        };
        db.properties.unshift(row);
        return row;
      }
    );

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: "PROPERTY_ONBOARDED",
        target: `${created.name} (${created.property_code})`,
        old_value: null,
        new_value: `rate=${created.commission_rate}%, status=${created.status}`,
        ip_address: ip,
      });
    } catch (auditErr) {
      console.error("[PROPERTY_POST_AUDIT_ERROR]", auditErr);
    }

    try {
      const snapshot = await loadVaultSnapshot();
      await dispatchWebPushNotifications(snapshot.push_subscriptions, {
        title: "New TapServe Property Onboarded",
        body: `${created.name} (${created.property_code}) added at ${created.commission_rate}% commission.`,
        url: "/tapserve",
      });
    } catch (pushErr) {
      console.error("[PROPERTY_POST_PUSH_ERROR]", pushErr);
    }

    return NextResponse.json({ ok: true, property: created }, { status: 201 });
  } catch (err) {
    console.error("[TAPSERVE_PROPS_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to onboard property." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "manager"],
      "managing TapServe properties"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updatePropertySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodIssues(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const ip = getClientIp(req.headers);

    const result = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: existing, error: fetchErr } = await sb
          .from("properties")
          .select("*")
          .eq("id", input.id)
          .single();
        if (fetchErr || !existing) return null;

        const patch: Partial<Property> = {};
        if (input.commission_rate !== undefined) {
          patch.commission_rate = Number(input.commission_rate.toFixed(2));
        }
        if (input.status !== undefined) {
          patch.status = input.status;
          patch.suspension_reason =
            input.status === "suspended"
              ? sanitizeOptionalText(input.suspension_reason, 300) || "Suspended by Founder"
              : null;
        } else if (input.suspension_reason !== undefined) {
          patch.suspension_reason = sanitizeOptionalText(input.suspension_reason, 300);
        }
        if (input.upi_id !== undefined) patch.upi_id = sanitizeOptionalText(input.upi_id, 120);
        if (input.contact_phone !== undefined)
          patch.contact_phone = sanitizeOptionalText(input.contact_phone, 40);
        if (input.contact_email !== undefined)
          patch.contact_email = input.contact_email ? sanitizeEmail(input.contact_email) : null;
        if (input.base_url !== undefined) patch.base_url = sanitizeUrl(input.base_url);
        if (input.room_range !== undefined) patch.room_range = sanitizeText(input.room_range, 80);
        if (input.table_range !== undefined) patch.table_range = sanitizeText(input.table_range, 80);
        if (input.plans !== undefined) patch.plans = normalizePlans(input.plans);

        const { data: updated, error: updErr } = await sb
          .from("properties")
          .update(patch)
          .eq("id", input.id)
          .select()
          .single();
        if (updErr || !updated) throw new Error(updErr?.message || "Update failed");
        return { before: existing as Property, after: updated as Property };
      },
      (db) => {
        const idx = db.properties.findIndex((p) => p.id === input.id);
        if (idx === -1) return null;
        const before = { ...db.properties[idx] };
        const next = { ...db.properties[idx] };

        if (input.commission_rate !== undefined) {
          next.commission_rate = Number(input.commission_rate.toFixed(2));
        }
        if (input.status !== undefined) {
          next.status = input.status;
          next.suspension_reason =
            input.status === "suspended"
              ? sanitizeOptionalText(input.suspension_reason, 300) || "Suspended by Founder"
              : null;
        } else if (input.suspension_reason !== undefined) {
          next.suspension_reason = sanitizeOptionalText(input.suspension_reason, 300);
        }
        if (input.upi_id !== undefined) next.upi_id = sanitizeOptionalText(input.upi_id, 120);
        if (input.contact_phone !== undefined)
          next.contact_phone = sanitizeOptionalText(input.contact_phone, 40);
        if (input.contact_email !== undefined)
          next.contact_email = input.contact_email ? sanitizeEmail(input.contact_email) : null;
        if (input.base_url !== undefined) next.base_url = sanitizeUrl(input.base_url);
        if (input.room_range !== undefined) next.room_range = sanitizeText(input.room_range, 80);
        if (input.table_range !== undefined) next.table_range = sanitizeText(input.table_range, 80);
        if (input.plans !== undefined) next.plans = normalizePlans(input.plans);

        db.properties[idx] = next;
        return { before, after: next };
      }
    );

    if (!result) {
      return NextResponse.json({ error: "Property not found." }, { status: 404 });
    }

    try {
      if (result.before.commission_rate !== result.after.commission_rate) {
        await recordAuditLog({
          actor: auth.session.name,
          action: "COMMISSION_RATE_UPDATED",
          target: `${result.after.name} (${result.after.property_code})`,
          old_value: `${result.before.commission_rate}%`,
          new_value: `${result.after.commission_rate}%`,
          ip_address: ip,
        });
      }

      if (result.before.status !== result.after.status) {
        await recordAuditLog({
          actor: auth.session.name,
          action:
            result.after.status === "suspended" ? "PROPERTY_SUSPENDED" : "PROPERTY_STATUS_CHANGED",
          target: `${result.after.name} (${result.after.property_code})`,
          old_value: result.before.status,
          new_value:
            result.after.status === "suspended"
              ? `suspended (${result.after.suspension_reason || "No reason"})`
              : result.after.status,
          ip_address: ip,
        });
      }
    } catch (auditErr) {
      console.error("[PROPERTY_PATCH_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, property: result.after });
  } catch (err) {
    console.error("[TAPSERVE_PROPS_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update property." },
      { status: 500 }
    );
  }
}
