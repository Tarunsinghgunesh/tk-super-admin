import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { pushSubscribeSchema } from "@/lib/validation";
import { PushSubscriptionRecord } from "@/types/vault";

export async function POST(req: Request) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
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
      member_email: auth.session.email,
      member_name: auth.session.name,
      user_agent: userAgent,
      created_at: new Date().toISOString(),
    };

    await mutateLocalOrSupabase(
      async (sb) => {
        let { error } = await sb
          .from("push_subscriptions")
          .upsert(record, { onConflict: "endpoint" });

        if (error && /member_email|member_name/i.test(error.message)) {
          const legacyRecord = { ...record };
          delete legacyRecord.member_email;
          delete legacyRecord.member_name;
          const retry = await sb
            .from("push_subscriptions")
            .upsert(legacyRecord, { onConflict: "endpoint" });
          error = retry.error;
        }

        if (error) {
          throw new Error(error.message || "Failed to save push subscription.");
        }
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
      target: `${auth.session.name} (${auth.session.email})`,
      new_value: userAgent.slice(0, 80),
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[PUSH_SUBSCRIBE_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save push subscription." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    let endpoint = "";
    try {
      const body = (await req.json()) as { endpoint?: string };
      endpoint = (body?.endpoint || "").trim();
    } catch {
      endpoint = new URL(req.url).searchParams.get("endpoint")?.trim() || "";
    }

    if (!endpoint) {
      return NextResponse.json({ error: "Subscription endpoint is required." }, { status: 400 });
    }

    await mutateLocalOrSupabase(
      async (sb) => {
        const { error } = await sb
          .from("push_subscriptions")
          .delete()
          .eq("endpoint", endpoint);
        if (error) {
          throw new Error(error.message || "Failed to remove push subscription.");
        }
        return true;
      },
      (db) => {
        db.push_subscriptions = db.push_subscriptions.filter((s) => s.endpoint !== endpoint);
        return true;
      }
    );

    await recordAuditLog({
      actor: auth.session.name,
      action: "PUSH_UNSUBSCRIBED",
      target: `${auth.session.name} (${auth.session.email})`,
      new_value: "Browser push alerts disabled",
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[PUSH_UNSUBSCRIBE_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to remove push subscription." },
      { status: 500 }
    );
  }
}
