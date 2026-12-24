import * as webpush from "web-push";
import { mutateLocalOrSupabase } from "@/lib/db";
import { CommsCategory, CommsPriority, PushSubscriptionRecord } from "@/types/vault";

let configuredKeyPairSig: string | null = null;

export function getVapidConfigDiagnostics() {
  const nextPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
  const serverPublic = process.env.VAPID_PUBLIC_KEY?.trim() || "";
  const resolvedPublic = nextPublic || serverPublic;
  const priv = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject =
    process.env.VAPID_SUBJECT?.trim() || "mailto:founder@tkwebsolutions.in";

  return {
    vapidReady: Boolean(resolvedPublic && priv),
    vapidMismatch: Boolean(nextPublic && serverPublic && nextPublic !== serverPublic),
    resolvedPublic,
    priv,
    subject,
  };
}

function ensureVapidConfigured(): { vapidReady: boolean; vapidMismatch: boolean } {
  const { vapidReady, vapidMismatch, resolvedPublic, priv, subject } =
    getVapidConfigDiagnostics();

  if (!vapidReady) {
    return { vapidReady: false, vapidMismatch };
  }

  const sig = `${subject}:${resolvedPublic}:${priv.slice(0, 8)}`;
  if (configuredKeyPairSig !== sig) {
    webpush.setVapidDetails(subject, resolvedPublic, priv);
    configuredKeyPairSig = sig;
  }
  return { vapidReady: true, vapidMismatch };
}

async function cleanupExpiredEndpoints(endpoints: string[]): Promise<number> {
  if (endpoints.length === 0) return 0;
  try {
    await mutateLocalOrSupabase(
      async (sb) => {
        await sb.from("push_subscriptions").delete().in("endpoint", endpoints);
        return endpoints.length;
      },
      (db) => {
        const set = new Set(endpoints);
        db.push_subscriptions = (db.push_subscriptions || []).filter(
          (s) => !set.has(s.endpoint)
        );
        return endpoints.length;
      }
    );
    return endpoints.length;
  } catch (err) {
    console.error("[PUSH_CLEANUP_ERROR]", err instanceof Error ? err.message : "unknown");
    return 0;
  }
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

export interface PushDeliveryDeviceResult {
  endpoint_prefix: string;
  member_email: string | null;
  ok: boolean;
  statusCode?: number;
  error?: string;
}

export interface PushDispatchDiagnostics {
  sent: number;
  failed: number;
  expired_removed: number;
  targeted: number;
  no_subscriptions: boolean;
  vapidReady: boolean;
  vapidMismatch: boolean;
  results: PushDeliveryDeviceResult[];
}

export async function dispatchWebPushNotifications(
  subscriptions: PushSubscriptionRecord[],
  payload: RichPushPayload
): Promise<PushDispatchDiagnostics> {
  const { vapidReady, vapidMismatch } = ensureVapidConfigured();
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
    return {
      sent: 0,
      failed: 0,
      expired_removed: 0,
      targeted: filtered.length,
      no_subscriptions: filtered.length === 0,
      vapidReady,
      vapidMismatch,
      results: [],
    };
  }

  let sent = 0;
  let failed = 0;
  const expiredEndpoints: string[] = [];
  const results: PushDeliveryDeviceResult[] = [];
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
        results.push({
          endpoint_prefix: sub.endpoint.slice(0, 48),
          member_email: sub.member_email || null,
          ok: true,
        });
      } catch (err) {
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : undefined;
        const errMsg = err instanceof Error ? err.message : "Push delivery error";
        if (statusCode === 410 || statusCode === 404) {
          expiredEndpoints.push(sub.endpoint);
        }
        console.error(
          "[WEB_PUSH_DELIVERY_FAILED]",
          sub.member_email || sub.endpoint.slice(0, 40),
          statusCode || "",
          errMsg
        );
        failed += 1;
        results.push({
          endpoint_prefix: sub.endpoint.slice(0, 48),
          member_email: sub.member_email || null,
          ok: false,
          statusCode,
          error: errMsg.slice(0, 140),
        });
      }
    })
  );

  const expired_removed = await cleanupExpiredEndpoints(expiredEndpoints);

  return {
    sent,
    failed,
    expired_removed,
    targeted: filtered.length,
    no_subscriptions: false,
    vapidReady,
    vapidMismatch,
    results,
  };
}
