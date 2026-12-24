import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { loadVaultSnapshot } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { TEAM_ROSTER } from "@/lib/rbac";
import { sanitizeText } from "@/lib/sanitize";
import { pushSendSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = pushSendSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid push payload." }, { status: 400 });
  }

  const targetSelf =
    rawBody.target_self !== false || auth.session.role !== "super_admin";
  const snapshot = await loadVaultSnapshot();
  const member = TEAM_ROSTER.find(
    (m) => m.name.toLowerCase() === auth.session.name.toLowerCase()
  );

  const result = await dispatchWebPushNotifications(snapshot.push_subscriptions, {
    title: sanitizeText(parsed.data.title, 120),
    body: sanitizeText(parsed.data.body, 300),
    excerpt: sanitizeText(parsed.data.body, 300),
    priority: "high",
    category: "update",
    sender: auth.session.name,
    url: sanitizeText(parsed.data.url, 300),
    deepLink: sanitizeText(parsed.data.url, 300),
    tag: sanitizeText(parsed.data.tag, 80),
    ...(targetSelf
      ? {
          targetMemberNames: [auth.session.name],
          targetEmails: member
            ? [auth.session.email, member.primaryEmail, ...member.aliases]
            : [auth.session.email],
          includeUntagged: auth.session.role === "super_admin",
        }
      : {}),
  });

  return NextResponse.json({
    ok: true,
    target_self: targetSelf,
    subscriptions: snapshot.push_subscriptions.length,
    ...result,
  });
}
