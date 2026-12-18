import * as webpush from "web-push";
import { PushSubscriptionRecord } from "@/types/vault";

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:tarunsinghgunesh@gmail.com";

  if (!pub || !priv) return false;
  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, pub, priv);
    vapidConfigured = true;
  }
  return true;
}

export async function dispatchWebPushNotifications(
  subscriptions: PushSubscriptionRecord[],
  payload: { title: string; body: string; url?: string; tag?: string }
): Promise<{ sent: number; failed: number; vapidReady: boolean }> {
  const vapidReady = ensureVapidConfigured();
  if (!vapidReady || subscriptions.length === 0) {
    return { sent: 0, failed: 0, vapidReady };
  }

  let sent = 0;
  let failed = 0;
  const message = JSON.stringify(payload);

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          message
        );
        sent += 1;
      } catch {
        failed += 1;
      }
    })
  );

  return { sent, failed, vapidReady };
}
