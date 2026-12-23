import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { ledgerActionSchema } from "@/lib/validation";
import { TapServeLedgerEntry } from "@/types/vault";

function formatZodIssues(err: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } }): string {
  const flat = err.flatten().fieldErrors;
  const messages = Object.entries(flat)
    .flatMap(([field, msgs]) => (msgs && msgs.length ? [`${field}: ${msgs[0]}`] : []));
  return messages.length > 0 ? messages.join(" | ") : "Validation failed.";
}

function normalizePhoneKey(phone?: string | null): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.length > 10 ? digits.slice(-10) : digits;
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
      const snapshot = await loadVaultSnapshot();
      const minBill = Number(snapshot.settings.min_order_bill_for_fee ?? 500);
      const cleanGuestPhone = sanitizeOptionalText(input.guest_phone, 30);

      const created = await mutateLocalOrSupabase(
        async (sb) => {
          const { data: prop } = await sb
            .from("properties")
            .select("*")
            .eq("id", input.property_id)
            .single();
          if (!prop) return null;

          const rate = Number(prop.commission_rate ?? snapshot.settings.platform_fee_rate ?? 3);
          const basePrice = Number(input.base_total);
          const feeApplied =
            basePrice < minBill ? 0 : Math.round(basePrice * (rate / 100));
          const displayMrp =
            input.display_mrp_total && input.display_mrp_total >= basePrice
              ? Number(input.display_mrp_total)
              : basePrice;
          const discountGiven =
            input.discount_given !== undefined
              ? Number(input.discount_given)
              : Math.max(0, Number((displayMrp - basePrice).toFixed(2)));
          const loyaltyPoint =
            input.loyalty_point_awarded !== undefined
              ? input.loyalty_point_awarded
              : cleanGuestPhone
                ? 1
                : 0;

          const row: TapServeLedgerEntry = {
            id: crypto.randomUUID(),
            property_id: prop.id,
            order_ref: cleanRef,
            base_total: basePrice,
            display_mrp_total: displayMrp,
            discount_given: discountGiven,
            base_price_total: basePrice,
            platform_fee_applied: feeApplied,
            guest_phone: cleanGuestPhone,
            loyalty_point_awarded: loyaltyPoint,
            loyalty_reward_claimed: false,
            commission_rate_applied: basePrice < minBill ? 0 : rate,
            commission_amount: feeApplied,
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
          const rate = Number(prop.commission_rate ?? db.settings.platform_fee_rate ?? 3);
          const basePrice = Number(input.base_total);
          const feeApplied =
            basePrice < minBill ? 0 : Math.round(basePrice * (rate / 100));
          const displayMrp =
            input.display_mrp_total && input.display_mrp_total >= basePrice
              ? Number(input.display_mrp_total)
              : basePrice;
          const discountGiven =
            input.discount_given !== undefined
              ? Number(input.discount_given)
              : Math.max(0, Number((displayMrp - basePrice).toFixed(2)));
          const loyaltyPoint =
            input.loyalty_point_awarded !== undefined
              ? input.loyalty_point_awarded
              : cleanGuestPhone
                ? 1
                : 0;

          const row: TapServeLedgerEntry = {
            id: crypto.randomUUID(),
            property_id: prop.id,
            order_ref: cleanRef,
            base_total: basePrice,
            display_mrp_total: displayMrp,
            discount_given: discountGiven,
            base_price_total: basePrice,
            platform_fee_applied: feeApplied,
            guest_phone: cleanGuestPhone,
            loyalty_point_awarded: loyaltyPoint,
            loyalty_reward_claimed: false,
            commission_rate_applied: basePrice < minBill ? 0 : rate,
            commission_amount: feeApplied,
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

    if (input.action === "claim_loyalty") {
      const targetPhoneKey = normalizePhoneKey(input.guest_phone);
      if (!targetPhoneKey) {
        return NextResponse.json({ error: "Invalid guest phone number." }, { status: 400 });
      }

      const snapshot = await loadVaultSnapshot();
      const targetPoints = Math.max(1, Number(snapshot.settings.loyalty_target_points ?? 5));

      const claimed = await mutateLocalOrSupabase(
        async (sb) => {
          const { data: rows, error } = await sb
            .from("tapserve_ledger")
            .select("*")
            .eq("property_id", input.property_id)
            .order("created_at", { ascending: false });
          if (error || !rows) throw new Error(error?.message || "Failed to load ledger");

          const guestRows = (rows as TapServeLedgerEntry[]).filter(
            (r) => normalizePhoneKey(r.guest_phone) === targetPhoneKey
          );
          const totalPts = guestRows.reduce(
            (s, r) => s + Number(r.loyalty_point_awarded ?? 0),
            0
          );
          const claimedCount = guestRows.filter((r) => Boolean(r.loyalty_reward_claimed)).length;
          const unlockedTotal = Math.floor(totalPts / targetPoints);
          if (unlockedTotal <= claimedCount) {
            return { error: "Guest has not reached enough points for an unclaimed reward yet." };
          }

          const rowToMark = guestRows.find((r) => !r.loyalty_reward_claimed);
          if (!rowToMark) {
            return { error: "No unclaimed order row found for this guest." };
          }
          const { data: updated, error: updErr } = await sb
            .from("tapserve_ledger")
            .update({ loyalty_reward_claimed: true })
            .eq("id", rowToMark.id)
            .select()
            .single();
          if (updErr || !updated) throw new Error(updErr?.message || "Failed to claim reward");
          return { entry: updated as TapServeLedgerEntry, claimedCount: claimedCount + 1 };
        },
        (db) => {
          const guestRows = db.tapserve_ledger.filter(
            (r) =>
              r.property_id === input.property_id &&
              normalizePhoneKey(r.guest_phone) === targetPhoneKey
          );
          const totalPts = guestRows.reduce(
            (s, r) => s + Number(r.loyalty_point_awarded ?? 0),
            0
          );
          const claimedCount = guestRows.filter((r) => Boolean(r.loyalty_reward_claimed)).length;
          const unlockedTotal = Math.floor(totalPts / targetPoints);
          if (unlockedTotal <= claimedCount) {
            return { error: "Guest has not reached enough points for an unclaimed reward yet." };
          }
          const rowToMark = guestRows.find((r) => !r.loyalty_reward_claimed);
          if (!rowToMark) {
            return { error: "No unclaimed order row found for this guest." };
          }
          rowToMark.loyalty_reward_claimed = true;
          return { entry: rowToMark, claimedCount: claimedCount + 1 };
        }
      );

      if ("error" in claimed) {
        return NextResponse.json({ error: claimed.error }, { status: 400 });
      }

      try {
        await recordAuditLog({
          actor: auth.session.name,
          action: "TAPSERVE_LOYALTY_CLAIMED",
          target: `${input.guest_phone} (${input.property_id})`,
          new_value: `${snapshot.settings.loyalty_reward_offer || "Reward"} claimed (Total claimed: ${claimed.claimedCount})`,
          ip_address: ip,
        });
      } catch (auditErr) {
        console.error("[LOYALTY_CLAIM_AUDIT_ERROR]", auditErr);
      }

      return NextResponse.json({ ok: true, entry: claimed.entry, claimed_count: claimed.claimedCount });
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
