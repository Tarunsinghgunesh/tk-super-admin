"use client";

import React, { useEffect, useState } from "react";
import {
  BellRing,
  Building,
  CheckCircle2,
  CreditCard,
  Lock,
  Plug,
  Save,
  ShieldAlert,
  Sliders,
  Unlock,
  Volume2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { playAlertChime, setSavedAlertTone, setSoundMuted } from "@/lib/audioChime";
import { TEAM_ROSTER } from "@/lib/rbac";
import { AlertTone } from "@/types/vault";

export default function SettingsPage() {
  const {
    data,
    session,
    loading,
    refreshData,
    notify,
    pushPermission,
    pushSubscribed,
    togglePushNotifications,
    testPushNotification,
  } = useVault();

  async function handleToggleMemberAccess(
    memberId: string,
    enabled?: boolean,
    unlockOtp?: boolean
  ) {
    const res = await fetch("/api/admin/access-control", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, enabled, unlockOtp }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("Access Update Failed", json.error || "Not permitted.", "error");
      return;
    }
    notify(
      unlockOtp ? "OTP Lockout Cleared" : enabled ? "Access Turned ON" : "Access Turned OFF",
      "Updated live access controls cleanly."
    );
    await refreshData();
  }

  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    company_name: "TK Web Solutions",
    founder_name: "Tarun Singh",
    company_address: "",
    company_phone: "",
    company_email: "",
    company_website: "tkwebsolutions.in",
    gst_udyam_note: "",
    document_footer_text: "",
    global_commission_rate: "3.00",
    platform_fee_rate: "3.00",
    min_order_bill_for_fee: "500",
    default_markup_pct: "10",
    loyalty_target_points: "5",
    loyalty_reward_offer: "10% OFF next bill",
    default_suspension_message: "",
    default_upi_vpa: "tarun.8240@ptyes",
    invoice_prefix: "TK-INV-2026-",
    agreement_prefix: "TK-AGR-2026-",
    default_gst_rate: "0",
    alert_chime_enabled: true,
    alert_tone: "soft-chime" as AlertTone,
    push_notifications_enabled: true,
  });

  useEffect(() => {
    if (!data) return;
    const s = data.settings;
    setForm({
      company_name: s.company_name,
      founder_name: s.founder_name,
      company_address: s.company_address,
      company_phone: s.company_phone,
      company_email: s.company_email,
      company_website: s.company_website,
      gst_udyam_note: s.gst_udyam_note,
      document_footer_text: s.document_footer_text,
      global_commission_rate: String(s.global_commission_rate),
      platform_fee_rate: String(s.platform_fee_rate ?? 3.0),
      min_order_bill_for_fee: String(s.min_order_bill_for_fee ?? 500),
      default_markup_pct: String(s.default_markup_pct ?? 10),
      loyalty_target_points: String(s.loyalty_target_points ?? 5),
      loyalty_reward_offer: s.loyalty_reward_offer || "10% OFF next bill",
      default_suspension_message: s.default_suspension_message,
      default_upi_vpa: s.default_upi_vpa,
      invoice_prefix: s.invoice_prefix,
      agreement_prefix: s.agreement_prefix,
      default_gst_rate: String(s.default_gst_rate),
      alert_chime_enabled: s.alert_chime_enabled,
      alert_tone: s.alert_tone,
      push_notifications_enabled: s.push_notifications_enabled,
    });
  }, [data]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          global_commission_rate: Number(form.global_commission_rate),
          platform_fee_rate: Number(form.platform_fee_rate),
          min_order_bill_for_fee: Number(form.min_order_bill_for_fee),
          default_markup_pct: Number(form.default_markup_pct),
          loyalty_target_points: Number(form.loyalty_target_points),
          default_gst_rate: Number(form.default_gst_rate),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        notify("Save Failed", json.error || "Check your settings fields.", "error");
        return;
      }
      setSavedAlertTone(form.alert_tone);
      setSoundMuted(!form.alert_chime_enabled);
      notify(
        "Live Settings Saved",
        "All dashboard, billing & TapServe public defaults updated immediately.",
        "success",
        form.alert_chime_enabled
      );
      await refreshData();
    } finally {
      setSaving(false);
    }
  }

  async function handleTestPush() {
    await testPushNotification(false);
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
      title="Live Settings & Connected Apps"
      subtitle="Edit agency branding, TapServe controls, billing prefixes & alert tones directly from the dashboard"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          <form onSubmit={handleSaveSettings} className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* 1. Agency Branding */}
              <div className="glass-card rounded-2xl p-6 space-y-4">
                <h2 className="text-sm font-extrabold text-[#6E142C] flex items-center gap-2">
                  <Building className="h-4 w-4 text-[#8B1E3F]" />
                  Agency Branding & Legal Footer
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                      Business Name
                    </label>
                    <input
                      required
                      value={form.company_name}
                      onChange={(e) => setForm((f) => ({ ...f, company_name: e.target.value }))}
                      className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                      Founder Name
                    </label>
                    <input
                      required
                      value={form.founder_name}
                      onChange={(e) => setForm((f) => ({ ...f, founder_name: e.target.value }))}
                      className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                      Phone
                    </label>
                    <input
                      required
                      value={form.company_phone}
                      onChange={(e) => setForm((f) => ({ ...f, company_phone: e.target.value }))}
                      className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                      Email
                    </label>
                    <input
                      required
                      type="email"
                      value={form.company_email}
                      onChange={(e) => setForm((f) => ({ ...f, company_email: e.target.value }))}
                      className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                      Website
                    </label>
                    <input
                      required
                      value={form.company_website}
                      onChange={(e) => setForm((f) => ({ ...f, company_website: e.target.value }))}
                      className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                      Address
                    </label>
                    <input
                      required
                      value={form.company_address}
                      onChange={(e) => setForm((f) => ({ ...f, company_address: e.target.value }))}
                      className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                    GST / Udyam Registration Note
                  </label>
                  <input
                    value={form.gst_udyam_note}
                    onChange={(e) => setForm((f) => ({ ...f, gst_udyam_note: e.target.value }))}
                    className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                    Invoice / Agreement / Report Footer Text
                  </label>
                  <input
                    value={form.document_footer_text}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, document_footer_text: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* 2. TapServe Global Controls & Payments/Billing */}
              <div className="space-y-6">
                <div className="glass-card rounded-2xl p-6 space-y-4">
                  <h2 className="text-sm font-extrabold text-[#6E142C] flex items-center gap-2">
                    <Sliders className="h-4 w-4 text-[#8B1E3F]" />
                    TapServe Global Controls (Exposed to Client Apps)
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Default Global Commission %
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
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Platform Fee Rate (%)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="50"
                        value={form.platform_fee_rate}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, platform_fee_rate: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Min Bill for Fee (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={form.min_order_bill_for_fee}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, min_order_bill_for_fee: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm font-bold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Default Markup (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="100"
                        value={form.default_markup_pct}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, default_markup_pct: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Loyalty Target Points
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={form.loyalty_target_points}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, loyalty_target_points: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Loyalty Reward Offer
                      </label>
                      <input
                        required
                        value={form.loyalty_reward_offer}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, loyalty_reward_offer: e.target.value }))
                        }
                        placeholder="e.g. 10% OFF next bill"
                        className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-semibold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                      Default Suspension / Payment-Due Message
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={form.default_suspension_message}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, default_suspension_message: e.target.value }))
                      }
                      className="w-full rounded-xl border border-[#FDE2E7] bg-white p-2.5 text-xs"
                    />
                  </div>
                </div>

                <div className="glass-card rounded-2xl p-6 space-y-4">
                  <h2 className="text-sm font-extrabold text-[#6E142C] flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-[#8B1E3F]" />
                    Payments & Billing Defaults
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Default UPI VPA
                      </label>
                      <input
                        required
                        value={form.default_upi_vpa}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, default_upi_vpa: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Default GST %
                      </label>
                      <select
                        value={form.default_gst_rate}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, default_gst_rate: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-bold"
                      >
                        <option value="0">0% (Exempt / Non-GST)</option>
                        <option value="5">5% GST</option>
                        <option value="12">12% GST</option>
                        <option value="18">18% GST</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Invoice Prefix
                      </label>
                      <input
                        required
                        value={form.invoice_prefix}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, invoice_prefix: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#4A3B40] mb-1">
                        Agreement Prefix
                      </label>
                      <input
                        required
                        value={form.agreement_prefix}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, agreement_prefix: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Notifications & Diagnostics */}
            <div className="glass-pink rounded-2xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              <div className="lg:col-span-7 space-y-3">
                <h2 className="text-sm font-extrabold text-[#6E142C]">
                  Notifications & Alert Chime Preferences
                </h2>
                <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-[#4A3B40]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.alert_chime_enabled}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, alert_chime_enabled: e.target.checked }))
                      }
                      className="accent-[#8B1E3F]"
                    />
                    Alert Chime Default ON
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.push_notifications_enabled}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, push_notifications_enabled: e.target.checked }))
                      }
                      className="accent-[#8B1E3F]"
                    />
                    Push Alerts Enabled
                  </label>

                  <div className="flex items-center gap-2">
                    <span>Tone:</span>
                    <select
                      value={form.alert_tone}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, alert_tone: e.target.value as AlertTone }))
                      }
                      className="rounded-xl border border-[#FDE2E7] bg-white px-3 py-1.5 text-xs font-bold text-[#6E142C]"
                    >
                      <option value="soft-chime">Soft Chime</option>
                      <option value="crisp-bell">Crisp Bell</option>
                      <option value="alert-ping">Alert Ping</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 flex flex-wrap justify-start lg:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playAlertChime(true, form.alert_tone);
                    notify("Chime Preview", `Playing "${form.alert_tone}" tone.`, "info");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#FDE2E7] px-3.5 py-2 text-xs font-bold text-[#6E142C]"
                >
                  <Volume2 className="h-4 w-4 text-[#8B1E3F]" />
                  Preview Tone
                </button>
                <button
                  type="button"
                  onClick={togglePushNotifications}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                    pushSubscribed
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                      : "bg-[#8B1E3F] border-[#8B1E3F] text-white hover:bg-[#6E142C]"
                  }`}
                >
                  <BellRing className="h-4 w-4" />
                  {pushSubscribed
                    ? "Push Alerts ON (Disable)"
                    : pushPermission === "granted"
                      ? "Enable Push Alerts"
                      : "Enable Push Alerts"}
                </button>
                <button
                  type="button"
                  onClick={handleTestPush}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#8B1E3F] text-[#8B1E3F] hover:bg-white px-3.5 py-2 text-xs font-bold"
                >
                  Test Push
                </button>
              </div>
              <div className="lg:col-span-12 rounded-xl bg-white/90 border border-[#F3C6D0] px-3.5 py-2.5 text-[11px] text-[#5E4A51] flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-[#6E142C]">Device Status:</strong> Permission:{" "}
                  <strong className="uppercase">{pushPermission}</strong> •{" "}
                  {pushSubscribed ? "Subscribed & synced" : "Not subscribed on this device"}
                </span>
                <span>
                  Tip: If alerts don&apos;t arrive on Android/iOS, allow site notifications, install as PWA, and set Battery mode to Unrestricted.
                </span>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 disabled:opacity-60 text-white px-6 py-3 text-sm font-extrabold shadow-lg shadow-[#8B1E3F]/20"
              >
                <Save className="h-4 w-4" />
                {saving ? "Saving Live Settings..." : "Save & Apply Settings Live"}
              </button>
            </div>
          </form>

          {/* Team Access & OTP Lockout Controls (Super Admin Only) */}
          {session.role === "super_admin" && (
            <div className="glass-card rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-[#6E142C] flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-[#8B1E3F]" />
                    Team Vault Access &amp; OTP Lockout Controls
                  </h2>
                  <p className="text-xs text-[#6B5A60]">
                    Accounts auto-lock for 30 min after 5 failed OTP attempts. Disabling Access immediately blocks all API &amp; dashboard routes (HTTP 403).
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {TEAM_ROSTER.map((member) => {
                  const access = data.settings.team_access_controls?.[member.id];
                  const isEnabled = member.role === "super_admin" ? true : access?.enabled !== false;
                  const isLocked = Boolean(
                    access?.otpLocked &&
                      (!access.lockedUntil || Date.parse(access.lockedUntil) > Date.now())
                  );
                  return (
                    <div
                      key={member.id}
                      className="rounded-2xl border border-[#FDE2E7] bg-[#FFF8F9] p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-extrabold text-[#1F171A]">{member.name}</p>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isLocked
                                ? "bg-rose-100 text-rose-800"
                                : isEnabled
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-slate-200 text-slate-700"
                            }`}
                          >
                            {isLocked ? "OTP Locked" : isEnabled ? "Active ON" : "Disabled OFF"}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6B5A60] mt-0.5">
                          {member.designation} • {member.primaryEmail}
                        </p>
                        {access && access.failedOtpCount > 0 && (
                          <p className="text-[10px] text-[#8B1E3F] font-semibold mt-1">
                            Failed OTP attempts: {access.failedOtpCount}/5
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {isLocked && (
                          <button
                            type="button"
                            onClick={() => handleToggleMemberAccess(member.id, undefined, true)}
                            className="min-h-[38px] inline-flex items-center gap-1 rounded-xl bg-amber-50 border border-amber-300 px-3 py-1.5 text-xs font-bold text-amber-900"
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            Unlock OTP
                          </button>
                        )}
                        {member.role !== "super_admin" ? (
                          <button
                            type="button"
                            onClick={() => handleToggleMemberAccess(member.id, !isEnabled, false)}
                            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${
                              isEnabled
                                ? "bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100"
                                : "bg-emerald-600 text-white hover:bg-emerald-700"
                            }`}
                          >
                            {isEnabled ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                            {isEnabled ? "Disable Access" : "Enable Access"}
                          </button>
                        ) : (
                          <span className="text-[11px] font-bold text-emerald-700 py-1.5">
                            Always Enabled (Super Admin)
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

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
