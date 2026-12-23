import crypto from "crypto";
import { NextResponse } from "next/server";
import { constantTimeCompare } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/rateLimit";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { publicTapServeOrderSchema } from "@/lib/validation";
import { TapServeLedgerEntry } from "@/types/vault";

function formatZodIssues(err: {
  flatten: () => { fieldErrors: Record<string, string[] | undefined>; formErrors: string[] };
}): string {
  const flat = err.flatten();
  const fieldMsgs = Object.entries(flat.fieldErrors).flatMap(([field, msgs]) =>
    msgs && msgs.length ? [`${field}: ${msgs[0]}`] : []
  );
  const all = [...flat.formErrors, ...fieldMsgs];
  return all.length > 0 ? all.join(" | ") : "Validation failed.";
}

function normalizePhoneKey(phone?: string | null): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Public order ingestion endpoint for TapServe client apps (e.g. Hotel Amar Palace).
 * Authenticated via propertyId + syncCode, enforces the min_order_bill_for_fee rule
 * server-side, and tracks 5-Point guest loyalty points.
 */
export async function POST(req: Request) {
  try {
    const ip = getClientIp(req.headers);
    const limit = checkSlidingWindowRateLimit(`pub_tapserve_order:${ip}`, 120, 60 * 1000, true);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = publicTapServeOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodIssues(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const db = await loadVaultSnapshot();
    const prop = db.properties.find(
      (p) => p.property_code.toLowerCase() === d.propertyId.trim().toLowerCase()
    );

    if (!prop || !constantTimeCompare(d.syncCode.trim(), prop.sync_code)) {
      return NextResponse.json({ error: "Invalid property credentials." }, { status: 404 });
    }

    if (prop.status === "suspended") {
      const suspensionMessage =
        prop.suspension_reason?.trim() || db.settings.default_suspension_message;
      return NextResponse.json(
        {
          error: "Property ordering is currently suspended.",
          status: prop.status,
          suspension_message: suspensionMessage,
        },
        { status: 403 }
      );
    }

    const cleanOrderRef = sanitizeText(d.order_ref, 80);
    const cleanGuestPhone = sanitizeOptionalText(d.guest_phone, 30);
    const guestKey = normalizePhoneKey(cleanGuestPhone);

    const minBill = Number(db.settings.min_order_bill_for_fee ?? 500);
    const effectiveRate = Number(prop.commission_rate ?? db.settings.platform_fee_rate ?? 3);
    const basePriceTotal = Number((d.base_price_total ?? d.base_total ?? 0).toFixed(2));
    const displayMrpTotal =
      d.display_mrp_total && d.display_mrp_total >= basePriceTotal
        ? Number(d.display_mrp_total.toFixed(2))
        : basePriceTotal;
    const discountGiven =
      d.discount_given !== undefined
        ? Number(d.discount_given.toFixed(2))
        : Math.max(0, Number((displayMrpTotal - basePriceTotal).toFixed(2)));

    // Strictly enforce platform fee rule on the server:
    // If base_price_total < min_order_bill_for_fee, platform_fee_applied = 0
    // Else platform_fee_applied = Math.round(base_price_total * (commission_rate / 100))
    const platformFeeApplied =
      basePriceTotal < minBill ? 0 : Math.round(basePriceTotal * (effectiveRate / 100));
    const appliedRate = basePriceTotal < minBill ? 0 : effectiveRate;

    const loyaltyTarget = Math.max(1, Number(db.settings.loyalty_target_points ?? 5));
    const loyaltyOffer = db.settings.loyalty_reward_offer || "10% OFF next bill";
    const loyaltyAwarded = guestKey
      ? d.loyalty_point_awarded !== undefined
        ? d.loyalty_point_awarded
        : 1
      : 0;

    // Idempotency check for retries on flaky mobile networks
    const existingOrder = db.tapserve_ledger.find(
      (l) => l.property_id === prop.id && l.order_ref === cleanOrderRef
    );

    let savedOrder: TapServeLedgerEntry;
    let duplicate = false;

    if (existingOrder) {
      savedOrder = existingOrder;
      duplicate = true;
    } else {
      const row: TapServeLedgerEntry = {
        id: crypto.randomUUID(),
        property_id: prop.id,
        order_ref: cleanOrderRef,
        base_total: basePriceTotal,
        display_mrp_total: displayMrpTotal,
        discount_given: discountGiven,
        base_price_total: basePriceTotal,
        platform_fee_applied: platformFeeApplied,
        guest_phone: cleanGuestPhone,
        loyalty_point_awarded: loyaltyAwarded,
        loyalty_reward_claimed: Boolean(d.reward_claimed && guestKey),
        commission_rate_applied: appliedRate,
        commission_amount: platformFeeApplied,
        payment_mode: d.payment_mode,
        status: platformFeeApplied === 0 ? "settled" : "unpaid",
        created_at: new Date().toISOString(),
      };

      savedOrder = await mutateLocalOrSupabase(
        async (sb) => {
          const { data, error } = await sb.from("tapserve_ledger").insert(row).select().single();
          if (error || !data) {
            throw new Error(error?.message || "Failed to insert order into tapserve_ledger.");
          }
          return data as TapServeLedgerEntry;
        },
        (localDb) => {
          localDb.tapserve_ledger.unshift(row);
          return row;
        }
      );

      try {
        await recordAuditLog({
          actor: `TapServe Client (${prop.property_code})`,
          action: "TAPSERVE_PUBLIC_ORDER_SYNCED",
          target: `${prop.name} — ${savedOrder.order_ref}`,
          new_value: `Base ₹${basePriceTotal}, MRP ₹${displayMrpTotal}, Fee ₹${platformFeeApplied} (${appliedRate}%), Guest=${cleanGuestPhone || "N/A"}`,
          ip_address: ip,
        });
      } catch (auditErr) {
        console.error("[PUBLIC_ORDER_AUDIT_ERROR]", auditErr);
      }

      try {
        await dispatchWebPushNotifications(db.push_subscriptions, {
          title: `TapServe Order: ${prop.name}`,
          body: `${savedOrder.order_ref} • Bill ₹${basePriceTotal} • Fee ₹${platformFeeApplied}`,
          url: "/tapserve",
        });
      } catch (pushErr) {
        console.error("[PUBLIC_ORDER_PUSH_ERROR]", pushErr);
      }
    }

    // Compute updated guest loyalty progress
    const updatedLedger = duplicate ? db.tapserve_ledger : [savedOrder, ...db.tapserve_ledger];
    const guestRows = guestKey
      ? updatedLedger.filter(
          (l) => l.property_id === prop.id && normalizePhoneKey(l.guest_phone) === guestKey
        )
      : [];
    const totalPoints = guestRows.reduce(
      (sum, r) => sum + Number(r.loyalty_point_awarded ?? 0),
      0
    );
    const claimedRewards = guestRows.filter((r) => Boolean(r.loyalty_reward_claimed)).length;
    const unlockedRewards = Math.floor(totalPoints / loyaltyTarget);
    const availableRewards = Math.max(0, unlockedRewards - claimedRewards);
    const remainingPts = Math.max(0, totalPoints - claimedRewards * loyaltyTarget);
    const pointsInCycle =
      availableRewards > 0 ? loyaltyTarget : remainingPts % loyaltyTarget;

    return NextResponse.json(
      {
        ok: true,
        duplicate,
        order: savedOrder,
        fee_rule: {
          min_order_bill_for_fee: minBill,
          commission_rate: appliedRate,
          platform_fee_applied: Number(savedOrder.platform_fee_applied ?? savedOrder.commission_amount),
          fee_waived: Number(savedOrder.base_price_total ?? savedOrder.base_total) < minBill,
        },
        loyalty: {
          guest_phone: cleanGuestPhone,
          points_awarded_this_order: Number(savedOrder.loyalty_point_awarded ?? 0),
          total_points: totalPoints,
          points_in_cycle: pointsInCycle,
          target_points: loyaltyTarget,
          unlocked_rewards: unlockedRewards,
          claimed_rewards: claimedRewards,
          available_rewards: availableRewards,
          reward_ready: availableRewards > 0,
          reward_offer: loyaltyOffer,
        },
      },
      { status: duplicate ? 200 : 201 }
    );
  } catch (err) {
    console.error("[PUBLIC_TAPSERVE_ORDER_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process TapServe order." },
      { status: 500 }
    );
  }
}
