import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { pushSubscribeSchema } from "@/lib/validation";
import { PushSubscriptionRecord } from "@/types/vault";

export async function POST(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = pushSubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid push subscription payload." }, { status: 400 });
  }

  const d = parsed.data;
  const userAgent = sanitizeText(req.headers.get("user-agent") || "Browser", 240);

  const record: PushSubscriptionRecord = {
    id: crypto.randomUUID(),
    endpoint: d.endpoint,
    p256dh: d.keys.p256dh,
    auth: d.keys.auth,
    user_agent: userAgent,
    created_at: new Date().toISOString(),
  };

  await mutateLocalOrSupabase(
    async (sb) => {
      await sb.from("push_subscriptions").upsert(record, { onConflict: "endpoint" });
      return record;
    },
    (db) => {
      const idx = db.push_subscriptions.findIndex((s) => s.endpoint === record.endpoint);
      if (idx >= 0) {
        db.push_subscriptions[idx] = record;
      } else {
        db.push_subscriptions.unshift(record);
      }
      return record;
    }
  );

  await recordAuditLog({
    actor: auth.session.name,
    action: "PUSH_SUBSCRIBED",
    target: "Founder PWA Push Endpoint",
    new_value: userAgent.slice(0, 80),
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
