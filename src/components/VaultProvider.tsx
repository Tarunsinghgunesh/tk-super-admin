"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  isSoundMuted,
  playAlertChime,
  setSavedAlertTone,
  setSoundMuted,
} from "@/lib/audioChime";
import { getRolePermissions, type RolePermissions, type VaultRole } from "@/lib/rbac";
import { VaultDatabase } from "@/types/vault";

export interface VaultIntegrations {
  supabase: boolean;
  gemini: boolean;
  vapid: boolean;
  resend: boolean;
  webhook: boolean;
}

export interface VaultSessionInfo {
  email: string;
  name: string;
  role: VaultRole;
  designation: string;
}

export interface VaultPayload extends VaultDatabase {
  session?: VaultSessionInfo;
  permissions?: RolePermissions;
  integrations: VaultIntegrations;
}

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone?: "success" | "error" | "info";
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface PushAlertPayload {
  title: string;
  body: string;
  excerpt?: string;
  priority?: string;
  category?: string;
  sender?: string;
  deepLink?: string;
  logId?: string;
  receivedAt: string;
}

interface VaultContextValue {
  data: VaultPayload | null;
  session: VaultSessionInfo;
  permissions: RolePermissions;
  loading: boolean;
  syncing: boolean;
  lastSyncedAt: Date | null;
  error: string | null;
  soundMuted: boolean;
  toggleMute: () => void;
  pushPermission: NotificationPermission | "unsupported";
  pushSubscribed: boolean;
  latestPushAlert: PushAlertPayload | null;
  dismissPushAlert: () => void;
  enablePushNotifications: () => Promise<boolean>;
  togglePushNotifications: () => Promise<boolean>;
  testPushNotification: (targetSelf?: boolean) => Promise<void>;
  canInstallPwa: boolean;
  promptInstallPwa: () => Promise<void>;
  refreshData: () => Promise<void>;
  notify: (title: string, description?: string, tone?: "success" | "error" | "info", chime?: boolean) => void;
}

const DEFAULT_SESSION: VaultSessionInfo = {
  email: "founder@tkwebsolutions.in",
  name: "Tarun Singh",
  role: "super_admin",
  designation: "Founder & Super Admin",
};

const VaultContext = createContext<VaultContextValue | null>(null);

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function VaultProvider({
  children,
  initialSession,
}: {
  children: React.ReactNode;
  initialSession?: VaultSessionInfo;
}) {
  const [data, setData] = useState<VaultPayload | null>(null);
  const [sessionState, setSessionState] = useState<VaultSessionInfo>(
    initialSession || DEFAULT_SESSION
  );
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [soundMuted, setSoundMutedState] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | "unsupported">(
    "default"
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [latestPushAlert, setLatestPushAlert] = useState<PushAlertPayload | null>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const prevUnreadRef = useRef<number | null>(null);
  const prevLedgerLenRef = useRef<number | null>(null);

  const notify = useCallback(
    (
      title: string,
      description?: string,
      tone: "success" | "error" | "info" = "success",
      chime = false
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, tone }]);
      if (chime) playAlertChime();
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const refreshData = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        window.location.href = res.status === 403 ? "/login?blocked=1" : "/login";
        return;
      }
      if (!res.ok) {
        throw new Error("Failed to load TK Vault dashboard data.");
      }
      const json = (await res.json()) as VaultPayload;
      if (json.session) {
        setSessionState(json.session);
      }

      const unread = (json.inbox_messages || []).filter((m) => !m.is_read).length;
      const ledgerLen = (json.tapserve_ledger || []).length;

      if (json.settings) {
        setSavedAlertTone(json.settings.alert_tone || "soft-chime");
      }

      if (prevUnreadRef.current !== null && unread > prevUnreadRef.current) {
        notify(
          "New Inbox Alert",
          "A new client message arrived in Unified Inbox.",
          "info",
          json.settings?.alert_chime_enabled !== false
        );
      } else if (prevLedgerLenRef.current !== null && ledgerLen > prevLedgerLenRef.current) {
        notify(
          "New TapServe Order",
          "Commission ledger updated.",
          "info",
          json.settings?.alert_chime_enabled !== false
        );
      }
      prevUnreadRef.current = unread;
      prevLedgerLenRef.current = ledgerLen;

      setData(json);
      setLastSyncedAt(new Date());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load data");
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, [notify]);

  useEffect(() => {
    setSoundMutedState(isSoundMuted());
    let installHandler: ((e: Event) => void) | null = null;
    if (typeof window !== "undefined") {
      if (!("Notification" in window)) {
        setPushPermission("unsupported");
      } else {
        setPushPermission(Notification.permission);
      }
      installHandler = (e: Event) => {
        e.preventDefault();
        setInstallEvent(e as BeforeInstallPromptEvent);
      };
      window.addEventListener("beforeinstallprompt", installHandler);

      if ("serviceWorker" in navigator) {
        navigator.serviceWorker
          .register("/sw.js")
          .then((reg) => reg.pushManager?.getSubscription())
          .then(async (sub) => {
            if (sub) {
              setPushSubscribed(true);
              const jsonSub = sub.toJSON();
              if (jsonSub.endpoint && jsonSub.keys?.p256dh && jsonSub.keys?.auth) {
                fetch("/api/push/subscribe", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    endpoint: jsonSub.endpoint,
                    keys: jsonSub.keys,
                  }),
                }).catch(() => undefined);
              }
            }
          })
          .catch(() => undefined);
        navigator.serviceWorker.addEventListener("message", (event) => {
          if (event.data?.type === "TK_PUSH_ALERT") {
            const payload = event.data.payload || {};
            setLatestPushAlert({
              title: payload.title || "TK Alert",
              body: payload.body || "New notification received",
              excerpt: payload.excerpt || undefined,
              priority: payload.priority || "normal",
              category: payload.category || "update",
              sender: payload.sender || undefined,
              deepLink: payload.deepLink || (payload.logId ? `/comms?notice=${payload.logId}` : "/comms"),
              logId: payload.logId || undefined,
              receivedAt: new Date().toISOString(),
            });
            notify(
              payload.title || "TK Alert",
              payload.excerpt || payload.body || "New notification received",
              "info",
              true
            );
            refreshData();
          }
        });
      }
    }
    refreshData();

    const handleResumeSync = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        refreshData();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleResumeSync);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("pageshow", handleResumeSync);
    }

    return () => {
      if (installHandler) {
        window.removeEventListener("beforeinstallprompt", installHandler);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleResumeSync);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("pageshow", handleResumeSync);
      }
    };
  }, [refreshData, notify]);

  const toggleMute = useCallback(() => {
    setSoundMutedState((prev) => {
      const next = !prev;
      setSoundMuted(next);
      if (!next) {
        playAlertChime(true);
      }
      return next;
    });
  }, []);

  const promptInstallPwa = useCallback(async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  }, [installEvent]);

  const enablePushNotifications = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) {
      notify("Push Unsupported", "This browser does not support Web Push notifications.", "error");
      return false;
    }

    const permission = await Notification.requestPermission();
    setPushPermission(permission);
    if (permission !== "granted") {
      notify("Permission Denied", "Allow browser notifications in site settings.", "error");
      return false;
    }

    const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidPublicKey) {
      notify("VAPID Key Missing", "Configure NEXT_PUBLIC_VAPID_PUBLIC_KEY in environment.", "error");
      return false;
    }

    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
        }));

      const jsonSub = sub.toJSON();
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: jsonSub.endpoint,
          keys: jsonSub.keys,
        }),
      });

      if (!res.ok) throw new Error("Failed to register push subscription.");
      setPushSubscribed(true);
      notify("Push Notifications Active", "You will receive live alerts on this device.", "success", true);
      await refreshData();
      return true;
    } catch (err) {
      notify(
        "Push Registration Failed",
        err instanceof Error ? err.message : "Could not subscribe",
        "error"
      );
      return false;
    }
  }, [notify, refreshData]);

  const togglePushNotifications = useCallback(async () => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return enablePushNotifications();
    }
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing && pushSubscribed) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: existing.endpoint }),
        });
        await existing.unsubscribe();
        setPushSubscribed(false);
        notify("Push Alerts Paused", "Unsubscribed this browser from Vault push alerts.", "info");
        await refreshData();
        return false;
      }
      return enablePushNotifications();
    } catch (err) {
      notify(
        "Push Toggle Error",
        err instanceof Error ? err.message : "Could not update push subscription",
        "error"
      );
      return false;
    }
  }, [enablePushNotifications, notify, pushSubscribed, refreshData]);

  const testPushNotification = useCallback(
    async (targetSelf = true) => {
      if (pushPermission === "denied") {
        notify(
          "Browser Notifications Blocked",
          "Allow notifications for vault.tkwebsolutions.in in browser site settings, then click Enable Push Alerts.",
          "error"
        );
        return;
      }
      if (!pushSubscribed) {
        const ok = await enablePushNotifications();
        if (!ok) return;
      }
      try {
        const res = await fetch("/api/push/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: "TK Vault Live Push Test",
            body: "Push + Service Worker + Sound alert verified for your device.",
            url: "/team?tab=leaves",
            tag: "tk-vault-test",
            target_self: targetSelf,
          }),
        });
        const json = (await res.json()) as {
          sent?: number;
          failed?: number;
          expired_removed?: number;
          targeted?: number;
          no_subscriptions?: boolean;
          vapidReady?: boolean;
          vapidMismatch?: boolean;
          error?: string;
        };
        if (!res.ok) {
          notify("Push Test Failed", json.error || "Could not send test push.", "error");
          return;
        }
        if (json.vapidMismatch) {
          notify(
            "VAPID Key Mismatch Detected",
            "NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PUBLIC_KEY differ on the server. Align both keys.",
            "error"
          );
          return;
        }
        if (!json.vapidReady) {
          notify(
            "VAPID Not Configured",
            "Add NEXT_PUBLIC_VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY in environment.",
            "error"
          );
          return;
        }
        if (json.no_subscriptions || (json.targeted || 0) === 0) {
          notify(
            "No Active Subscription Saved",
            "Click 'Enable Push Alerts' to register this browser first.",
            "error"
          );
          return;
        }
        playAlertChime(true);
        notify(
          (json.sent || 0) > 0 ? "Push Alert Delivered" : "Push Delivery Issue",
          `Sent: ${json.sent || 0}/${json.targeted || 0} • Failed: ${json.failed || 0}${
            (json.expired_removed || 0) > 0
              ? ` • Cleaned ${json.expired_removed} expired endpoint(s)`
              : ""
          }`,
          (json.sent || 0) > 0 ? "success" : "error",
          true
        );
      } catch (err) {
        notify(
          "Network Error",
          err instanceof Error ? err.message : "Could not reach /api/push/send",
          "error"
        );
      }
    },
    [enablePushNotifications, notify, pushPermission, pushSubscribed]
  );

  const permissions = data?.permissions || getRolePermissions(sessionState.role);

  return (
    <VaultContext.Provider
      value={{
        data,
        session: sessionState,
        permissions,
        loading,
        syncing,
        lastSyncedAt,
        error,
        soundMuted,
        toggleMute,
        pushPermission,
        pushSubscribed,
        latestPushAlert,
        dismissPushAlert: () => setLatestPushAlert(null),
        enablePushNotifications,
        togglePushNotifications,
        testPushNotification,
        canInstallPwa: Boolean(installEvent),
        promptInstallPwa,
        refreshData,
        notify,
      }}
    >
      {children}
      {/* Toast stack */}
      <div className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-2xl px-4 py-3 shadow-xl border backdrop-blur-xl transition-all ${
              t.tone === "error"
                ? "bg-[#FFF1F3]/95 border-[#8B1E3F]/40 text-[#6E142C]"
                : t.tone === "info"
                  ? "bg-white/95 border-[#FDE2E7] text-[#1F171A]"
                  : "bg-white/95 border-emerald-200 text-[#1F171A]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">{t.title}</p>
              <span
                className={`h-2 w-2 rounded-full ${
                  t.tone === "error"
                    ? "bg-[#8B1E3F]"
                    : t.tone === "info"
                      ? "bg-[#8B1E3F]"
                      : "bg-emerald-500"
                }`}
              />
            </div>
            {t.description && <p className="text-xs text-[#6B5A60] mt-0.5">{t.description}</p>}
          </div>
        ))}
      </div>
    </VaultContext.Provider>
  );
}

export function useVault() {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error("useVault must be used within VaultProvider");
  return ctx;
}
