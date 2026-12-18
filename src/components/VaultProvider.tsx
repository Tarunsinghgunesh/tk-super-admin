"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  isSoundMuted,
  playAlertChime,
  setSavedAlertTone,
  setSoundMuted,
} from "@/lib/audioChime";
import { VaultDatabase } from "@/types/vault";

export interface VaultIntegrations {
  supabase: boolean;
  gemini: boolean;
  vapid: boolean;
  resend: boolean;
  webhook: boolean;
}

export interface VaultPayload extends VaultDatabase {
  integrations: VaultIntegrations;
}

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone?: "success" | "error" | "info";
}

interface VaultContextValue {
  data: VaultPayload | null;
  loading: boolean;
  syncing: boolean;
  lastSyncedAt: Date | null;
  error: string | null;
  soundMuted: boolean;
  toggleMute: () => void;
  pushPermission: NotificationPermission | "unsupported";
  enablePushNotifications: () => Promise<boolean>;
  refreshData: () => Promise<void>;
  notify: (title: string, description?: string, tone?: "success" | "error" | "info", chime?: boolean) => void;
}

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

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<VaultPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [soundMuted, setSoundMutedState] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | "unsupported">(
    "default"
  );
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
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) {
        throw new Error("Failed to load TK Vault dashboard data.");
      }
      const json = (await res.json()) as VaultPayload;
      const unread = json.inbox_messages.filter((m) => !m.is_read).length;
      const ledgerLen = json.tapserve_ledger.length;

      if (json.settings) {
        setSavedAlertTone(json.settings.alert_tone || "soft-chime");
      }

      if (prevUnreadRef.current !== null && unread > prevUnreadRef.current) {
        if (json.settings?.alert_chime_enabled !== false) {
          notify("New Inbox Alert", "A new client message arrived in Unified Inbox.", "info", true);
        } else {
          notify("New Inbox Alert", "A new client message arrived in Unified Inbox.", "info", false);
        }
      } else if (prevLedgerLenRef.current !== null && ledgerLen > prevLedgerLenRef.current) {
        if (json.settings?.alert_chime_enabled !== false) {
          notify("New TapServe Order", "Commission ledger updated.", "info", true);
        } else {
          notify("New TapServe Order", "Commission ledger updated.", "info", false);
        }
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
    if (typeof window !== "undefined") {
      if (!("Notification" in window)) {
        setPushPermission("unsupported");
      } else {
        setPushPermission(Notification.permission);
      }
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js").catch(() => undefined);
        navigator.serviceWorker.addEventListener("message", (event) => {
          if (event.data?.type === "TK_PUSH_ALERT") {
            const payload = event.data.payload || {};
            notify(
              payload.title || "TK Alert",
              payload.body || "New notification received",
              "info",
              true
            );
            refreshData();
          }
        });
      }
    }
    refreshData();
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

  return (
    <VaultContext.Provider
      value={{
        data,
        loading,
        syncing,
        lastSyncedAt,
        error,
        soundMuted,
        toggleMute,
        pushPermission,
        enablePushNotifications,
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
