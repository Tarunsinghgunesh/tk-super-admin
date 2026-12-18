import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { loadVaultSnapshot } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { sanitizeText } from "@/lib/sanitize";
import { pushSendSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = pushSendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid push payload." }, { status: 400 });
  }

  const snapshot = await loadVaultSnapshot();
  const result = await dispatchWebPushNotifications(snapshot.push_subscriptions, {
    title: sanitizeText(parsed.data.title, 120),
    body: sanitizeText(parsed.data.body, 300),
    url: sanitizeText(parsed.data.url, 300),
    tag: sanitizeText(parsed.data.tag, 80),
  });

  return NextResponse.json({
    ok: true,
    subscriptions: snapshot.push_subscriptions.length,
    ...result,
  });
}
