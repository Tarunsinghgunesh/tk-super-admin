import * as webpush from "web-push";
import { CommsCategory, CommsPriority, PushSubscriptionRecord } from "@/types/vault";

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
  const pub =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
    process.env.VAPID_PUBLIC_KEY?.trim();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject =
    process.env.VAPID_SUBJECT?.trim() || "mailto:founder@tkwebsolutions.in";

  if (!pub || !priv) return false;
  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, pub, priv);
    vapidConfigured = true;
  }
  return true;
}

export interface RichPushPayload {
  title: string;
  body: string;
  excerpt?: string;
  priority?: CommsPriority;
  category?: CommsCategory;
  sender?: string;
  deepLink?: string;
  url?: string;
  tag?: string;
  logId?: string;
  targetMemberNames?: string[];
  targetEmails?: string[];
  includeUntagged?: boolean;
}

export async function dispatchWebPushNotifications(
  subscriptions: PushSubscriptionRecord[],
  payload: RichPushPayload
): Promise<{ sent: number; failed: number; targeted: number; vapidReady: boolean }> {
  const vapidReady = ensureVapidConfigured();
  const hasTargets =
    (payload.targetMemberNames && payload.targetMemberNames.length > 0) ||
    (payload.targetEmails && payload.targetEmails.length > 0);

  const filtered = hasTargets
    ? subscriptions.filter((sub) => {
        const subName = (sub.member_name || "").trim().toLowerCase();
        const subEmail = (sub.member_email || "").trim().toLowerCase();
        if (!subName && !subEmail) {
          return payload.includeUntagged === true;
        }
        const matchesName = (payload.targetMemberNames || []).some(
          (n) => n.trim().toLowerCase() === subName
        );
        const matchesEmail = (payload.targetEmails || []).some(
          (e) => e.trim().toLowerCase() === subEmail
        );
        return matchesName || matchesEmail;
      })
    : subscriptions;

  if (!vapidReady || filtered.length === 0) {
    return { sent: 0, failed: 0, targeted: filtered.length, vapidReady };
  }

  let sent = 0;
  let failed = 0;
  const resolvedDeepLink =
    payload.deepLink ||
    (payload.logId ? `/comms?notice=${encodeURIComponent(payload.logId)}` : payload.url || "/");

  const message = JSON.stringify({
    title: payload.title,
    body: payload.body,
    excerpt: payload.excerpt || payload.body,
    priority: payload.priority || "normal",
    category: payload.category || "update",
    sender: payload.sender || "TK Web Solutions",
    deepLink: resolvedDeepLink,
    url: resolvedDeepLink,
    logId: payload.logId || null,
    tag: payload.tag || "tk-vault-alert",
  });

  await Promise.all(
    filtered.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          message
        );
        sent += 1;
      } catch (err) {
        console.error(
          "[WEB_PUSH_DELIVERY_FAILED]",
          sub.member_email || sub.endpoint.slice(0, 40),
          err instanceof Error ? err.message : "unknown"
        );
        failed += 1;
      }
    })
  );

  return { sent, failed, targeted: filtered.length, vapidReady };
}
