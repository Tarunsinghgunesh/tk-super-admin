import { NextResponse } from "next/server";
import { constantTimeCompare } from "@/lib/auth";
import { loadVaultSnapshot } from "@/lib/db";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";

/**
 * Public read-only property kill-switch check endpoint for TapServe hotel/cafe client apps.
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
  const notice = orderingEnabled
    ? null
    : prop.suspension_reason
      ? `Ordering temporarily paused: ${prop.suspension_reason}. Please contact TK Web Solutions support.`
      : "Ordering temporarily paused for maintenance or pending settlement. Please contact TK Web Solutions.";

  return NextResponse.json(
    {
      property_code: prop.property_code,
      name: prop.name,
      status: prop.status,
      ordering_enabled: orderingEnabled,
      commission_rate: prop.commission_rate,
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
