"use client";

import React, { useEffect, useState } from "react";
import { BellRing, CheckCircle2, Plug, Save, Volume2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { playAlertChime } from "@/lib/audioChime";

export default function SettingsPage() {
  const {
    data,
    loading,
    refreshData,
    notify,
    pushPermission,
    enablePushNotifications,
  } = useVault();

  const [form, setForm] = useState({
    global_commission_rate: "3.00",
    default_upi_vpa: "",
    company_address: "",
    company_phone: "",
  });

  useEffect(() => {
    if (!data) return;
    setForm({
      global_commission_rate: String(data.settings.global_commission_rate),
      default_upi_vpa: data.settings.default_upi_vpa,
      company_address: data.settings.company_address,
      company_phone: data.settings.company_phone,
    });
  }, [data]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        global_commission_rate: Number(form.global_commission_rate),
      }),
    });
    if (!res.ok) {
      notify("Save Failed", "Check your settings fields.", "error");
      return;
    }
    notify("Settings Updated", "Global defaults saved and logged.");
    await refreshData();
  }

  async function handleTestPush() {
    const res = await fetch("/api/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "TK Super Admin OS Test Alert",
        body: "Web Push + Alert Chime pipeline verified on your device.",
        url: "/settings",
      }),
    });
    const json = await res.json();
    playAlertChime(true);
    if (res.ok) {
      notify(
        "Push Test Dispatched",
        `Sent to ${json.sent} device(s) • Subscriptions: ${json.subscriptions}`,
        "info"
      );
    }
  }

  const integrationCards = data
    ? [
        {
          name: "Supabase PostgreSQL + RLS",
          connected: data.integrations.supabase,
          detail: data.integrations.supabase
            ? "Connected via SUPABASE_URL & SERVICE_ROLE_KEY"
            : "Running on persistent Local Vault Store (.data); add SUPABASE_URL to switch",
        },
        {
          name: "Gemini AI Assistant",
          connected: data.integrations.gemini,
          detail: data.integrations.gemini
            ? "Live Gemini 2.5 Flash active on /api/ai/ask"
            : "Using deterministic Vault Analytics fallback until GEMINI_API_KEY is set",
        },
        {
          name: "Gmail / Resend OTP Mailer",
          connected: data.integrations.resend,
          detail: data.integrations.resend
            ? "Resend API configured for OTP delivery"
            : "Dev OTP logs to server terminal until RESEND_API_KEY is set",
        },
        {
          name: "Web Push (VAPID)",
          connected: data.integrations.vapid,
          detail: `${data.push_subscriptions.length} subscribed device(s) • Permission: ${pushPermission}`,
        },
        {
          name: "Meta Ads & Google Ads",
          connected: true,
          detail: "Tracked inside BrandBoost Retainers & ROAS Analytics",
        },
        {
          name: "WhatsApp / Webhook Gateway",
          connected: data.integrations.webhook,
          detail: "POST /api/webhooks/inbox ready with x-tk-webhook-secret",
        },
      ]
    : [];

  return (
    <AppShell
      title="Settings & Connected Apps"
      subtitle="Global defaults, UPI VPA, Web Push + Alert Tone diagnostics & integration health"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveSettings}
              className="lg:col-span-7 glass-card rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-base font-extrabold text-[#6E142C]">
                Global Agency & TapServe Configuration
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#4A3B40] mb-1">
                    Global Default Commission (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="50"
                    value={form.global_commission_rate}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, global_commission_rate: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#4A3B40] mb-1">
                    Primary UPI VPA
                  </label>
                  <input
                    required
                    value={form.default_upi_vpa}
                    onChange={(e) => setForm((f) => ({ ...f, default_upi_vpa: e.target.value }))}
                    className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#4A3B40] mb-1">
                  Official Address (Invoices & Agreements)
                </label>
                <input
                  required
                  value={form.company_address}
                  onChange={(e) => setForm((f) => ({ ...f, company_address: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#4A3B40] mb-1">
                  Official Phone
                </label>
                <input
                  required
                  value={form.company_phone}
                  onChange={(e) => setForm((f) => ({ ...f, company_phone: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-5 py-2.5 text-xs font-bold shadow"
              >
                <Save className="h-4 w-4" />
                Save Global Settings
              </button>
            </form>

            {/* Push & Chime Tester */}
            <div className="lg:col-span-5 glass-pink rounded-2xl p-6 space-y-4 flex flex-col justify-between">
              <div>
                <h2 className="text-base font-extrabold text-[#6E142C]">
                  PWA Push & Alert Chime Diagnostics
                </h2>
                <p className="text-xs text-[#6B5A60] mt-1">
                  Verify Web Push notifications (VAPID) and the Web Audio API alert chime for payment alerts, client leads, and TapServe orders.
                </p>
              </div>

              <div className="space-y-2.5">
                <button
                  onClick={enablePushNotifications}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-white border border-[#FDE2E7] hover:bg-[#FFF1F3] py-2.5 text-xs font-bold text-[#6E142C]"
                >
                  <BellRing className="h-4 w-4 text-[#8B1E3F]" />
                  {pushPermission === "granted"
                    ? "Push Permission Granted (Re-sync Device)"
                    : "Subscribe This Device for Web Push"}
                </button>

                <button
                  onClick={handleTestPush}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white py-2.5 text-xs font-bold shadow"
                >
                  <BellRing className="h-4 w-4" />
                  Send Test Push Notification
                </button>

                <button
                  onClick={() => {
                    playAlertChime(true);
                    notify("Alert Chime Tested", "Audio tone synthesized via Web Audio API.", "info");
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-[#8B1E3F] text-[#8B1E3F] hover:bg-white py-2.5 text-xs font-bold"
                >
                  <Volume2 className="h-4 w-4" />
                  Play Alert Chime Tone
                </button>
              </div>
            </div>
          </div>

          {/* Integration Status Cards */}
          <div>
            <h2 className="text-sm font-extrabold text-[#1F171A] mb-3 flex items-center gap-2">
              <Plug className="h-4 w-4 text-[#8B1E3F]" />
              Connected Services & Environment Status
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {integrationCards.map((card) => (
                <div key={card.name} className="glass-card rounded-2xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-extrabold text-[#1F171A]">{card.name}</p>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        card.connected
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {card.connected ? "READY" : "FALLBACK"}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6B5A60]">{card.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
