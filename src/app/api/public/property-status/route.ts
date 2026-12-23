import { NextResponse } from "next/server";
import { constantTimeCompare } from "@/lib/auth";
import { loadVaultSnapshot } from "@/lib/db";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";

/**
 * Public read-only property kill-switch & live config endpoint for TapServe hotel/cafe client apps.
 * Requires matching propertyId (property_code) and syncCode. Never returns sensitive owner data.
 */
export async function GET(req: Request) {
  const ip = getClientIp(req.headers);
  const limit = checkSlidingWindowRateLimit(`pub_status:${ip}`, 120, 60 * 1000, true);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const propertyId = sanitizeText(searchParams.get("propertyId") || "", 60);
  const syncCode = sanitizeText(searchParams.get("syncCode") || "", 60);

  if (!propertyId || !syncCode) {
    return NextResponse.json(
      { error: "Missing propertyId or syncCode query parameters." },
      { status: 400 }
    );
  }

  const db = await loadVaultSnapshot();
  const prop = db.properties.find(
    (p) => p.property_code.toLowerCase() === propertyId.toLowerCase()
  );

  if (!prop || !constantTimeCompare(syncCode, prop.sync_code)) {
    return NextResponse.json({ error: "Property credentials invalid." }, { status: 404 });
  }

  const orderingEnabled = prop.status !== "suspended";
  const suspensionMessage =
    prop.suspension_reason?.trim() || db.settings.default_suspension_message;
  const notice = orderingEnabled ? null : suspensionMessage;

  return NextResponse.json(
    {
      property_code: prop.property_code,
      name: prop.name,
      status: prop.status,
      ordering_enabled: orderingEnabled,
      commission_rate: prop.commission_rate,
      default_commission_rate: db.settings.global_commission_rate,
      platform_fee_rate: Number(db.settings.platform_fee_rate ?? prop.commission_rate ?? 3),
      min_order_bill_for_fee: Number(db.settings.min_order_bill_for_fee ?? 500),
      default_markup_pct: Number(db.settings.default_markup_pct ?? 10),
      loyalty_target_points: Number(db.settings.loyalty_target_points ?? 5),
      loyalty_reward_offer: db.settings.loyalty_reward_offer || "10% OFF next bill",
      suspension_message: suspensionMessage,
      notice,
      checked_at: new Date().toISOString(),
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
