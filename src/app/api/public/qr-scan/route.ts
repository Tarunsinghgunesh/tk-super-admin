import crypto from "crypto";
import { NextResponse } from "next/server";
import { constantTimeCompare } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase } from "@/lib/db";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { publicQrScanSchema } from "@/lib/validation";
import { DeviceType, QrScanEvent } from "@/types/vault";

function inferDeviceType(ua: string): DeviceType {
  const lower = ua.toLowerCase();
  if (/ipad|tablet|playbook|silk/.test(lower)) return "tablet";
  if (/mobi|android|iphone|ipod/.test(lower)) return "mobile";
  return "desktop";
}

/**
 * Public QR scan telemetry endpoint called by TapServe client apps when a guest opens a room/table QR link.
 */
export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  const limit = checkSlidingWindowRateLimit(`pub_qr_scan:${ip}`, 180, 60 * 1000, true);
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
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = publicQrScanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten() },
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

  const ua = sanitizeText(req.headers.get("user-agent") || "Unknown", 240);
  const deviceType: DeviceType = d.device_type ?? inferDeviceType(ua);

  const eventRow: QrScanEvent = {
    id: crypto.randomUUID(),
    property_id: prop.id,
    source_type: d.source_type,
    source_code: sanitizeText(d.source_code, 32).toUpperCase(),
    user_agent: ua,
    device_type: deviceType,
    scanned_at: new Date().toISOString(),
  };

  await mutateLocalOrSupabase(
    async (sb) => {
      const { error } = await sb.from("qr_scans").insert(eventRow);
      if (error) throw new Error(error.message);
      return eventRow;
    },
    (localDb) => {
      localDb.qr_scans.unshift(eventRow);
      return eventRow;
    }
  );

  return NextResponse.json(
    {
      ok: true,
      scan_id: eventRow.id,
      property_code: prop.property_code,
      source_type: eventRow.source_type,
      source_code: eventRow.source_code,
      scanned_at: eventRow.scanned_at,
    },
    { status: 201 }
  );
}
