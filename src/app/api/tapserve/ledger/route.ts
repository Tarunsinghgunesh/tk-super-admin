import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { ledgerActionSchema } from "@/lib/validation";
import { TapServeLedgerEntry } from "@/types/vault";

function formatZodIssues(err: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } }): string {
  const flat = err.flatten().fieldErrors;
  const messages = Object.entries(flat)
    .flatMap(([field, msgs]) => (msgs && msgs.length ? [`${field}: ${msgs[0]}`] : []));
  return messages.length > 0 ? messages.join(" | ") : "Validation failed.";
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "managing TapServe commission ledger"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = ledgerActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodIssues(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ip = getClientIp(req.headers);
    const input = parsed.data;

    if (input.action === "create_order") {
      const cleanRef = sanitizeText(input.order_ref, 80);
      const created = await mutateLocalOrSupabase(
        async (sb) => {
          const { data: prop } = await sb
            .from("properties")
            .select("*")
            .eq("id", input.property_id)
            .single();
          if (!prop) return null;

          const rate = Number(prop.commission_rate);
          const commission = Number(((input.base_total * rate) / 100).toFixed(2));
          const row: TapServeLedgerEntry = {
            id: crypto.randomUUID(),
            property_id: prop.id,
            order_ref: cleanRef,
            base_total: input.base_total,
            commission_rate_applied: rate,
            commission_amount: commission,
            payment_mode: input.payment_mode,
            status: "unpaid",
            created_at: new Date().toISOString(),
          };
          const { data, error } = await sb.from("tapserve_ledger").insert(row).select().single();
          if (error || !data) throw new Error(error?.message || "Insert failed");
          return { entry: data as TapServeLedgerEntry, propertyName: prop.name as string };
        },
        (db) => {
          const prop = db.properties.find((p) => p.id === input.property_id);
          if (!prop) return null;
          const rate = Number(prop.commission_rate);
          const commission = Number(((input.base_total * rate) / 100).toFixed(2));
          const row: TapServeLedgerEntry = {
            id: crypto.randomUUID(),
            property_id: prop.id,
            order_ref: cleanRef,
            base_total: input.base_total,
            commission_rate_applied: rate,
            commission_amount: commission,
            payment_mode: input.payment_mode,
            status: "unpaid",
            created_at: new Date().toISOString(),
          };
          db.tapserve_ledger.unshift(row);
          return { entry: row, propertyName: prop.name };
        }
      );

      if (!created) {
        return NextResponse.json({ error: "Property not found." }, { status: 404 });
      }

      try {
        await recordAuditLog({
          actor: auth.session.name,
          action: "TAPSERVE_ORDER_LOGGED",
          target: `${created.propertyName} — ${created.entry.order_ref}`,
          new_value: `₹${created.entry.commission_amount} (${created.entry.commission_rate_applied}% via ${created.entry.payment_mode.toUpperCase()})`,
          ip_address: ip,
        });
      } catch (auditErr) {
        console.error("[LEDGER_ORDER_AUDIT_ERROR]", auditErr);
      }

      try {
        const snapshot = await loadVaultSnapshot();
        await dispatchWebPushNotifications(snapshot.push_subscriptions, {
          title: `TapServe Order: ${created.propertyName}`,
          body: `${created.entry.order_ref} • Commission ₹${created.entry.commission_amount} (${created.entry.payment_mode.toUpperCase()})`,
          url: "/tapserve",
        });
      } catch (pushErr) {
        console.error("[LEDGER_ORDER_PUSH_ERROR]", pushErr);
      }

      return NextResponse.json({ ok: true, entry: created.entry }, { status: 201 });
    }

    if (input.action === "settle") {
      const settled = await mutateLocalOrSupabase(
        async (sb) => {
          const { data, error } = await sb
            .from("tapserve_ledger")
            .update({ status: "settled" })
            .eq("id", input.ledger_id)
            .select()
            .single();
          if (error || !data) return null;
          return data as TapServeLedgerEntry;
        },
        (db) => {
          const row = db.tapserve_ledger.find((l) => l.id === input.ledger_id);
          if (!row) return null;
          row.status = "settled";
          return row;
        }
      );

      if (!settled) {
        return NextResponse.json({ error: "Ledger entry not found." }, { status: 404 });
      }

      try {
        await recordAuditLog({
          actor: auth.session.name,
          action: "TAPSERVE_ENTRY_SETTLED",
          target: settled.order_ref,
          old_value: "unpaid",
          new_value: `settled (₹${settled.commission_amount})`,
          ip_address: ip,
        });
      } catch (auditErr) {
        console.error("[LEDGER_SETTLE_AUDIT_ERROR]", auditErr);
      }

      return NextResponse.json({ ok: true, entry: settled });
    }

    const settledCount = await mutateLocalOrSupabase(
      async (sb) => {
        const { data } = await sb
          .from("tapserve_ledger")
          .update({ status: "settled" })
          .eq("property_id", input.property_id)
          .eq("status", "unpaid")
          .select();
        return data?.length ?? 0;
      },
      (db) => {
        let count = 0;
        db.tapserve_ledger.forEach((l) => {
          if (l.property_id === input.property_id && l.status === "unpaid") {
            l.status = "settled";
            count += 1;
          }
        });
        return count;
      }
    );

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: "TAPSERVE_PROPERTY_SETTLED",
        target: input.property_id,
        old_value: "unpaid",
        new_value: `settled ${settledCount} ledger entries`,
        ip_address: ip,
      });
    } catch (auditErr) {
      console.error("[LEDGER_SETTLE_PROP_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, settled_count: settledCount });
  } catch (err) {
    console.error("[TAPSERVE_LEDGER_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process ledger action." },
      { status: 500 }
    );
  }
}
