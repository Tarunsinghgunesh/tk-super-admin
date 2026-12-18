"use client";

import React, { useMemo, useState } from "react";
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Percent,
  Plus,
  Power,
  ShieldCheck,
  Sliders,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { Property } from "@/types/vault";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

export default function TapServePage() {
  const { data, loading, refreshData, notify } = useVault();

  const [onboardOpen, setOnboardOpen] = useState(false);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<Property | null>(null);
  const [suspendReason, setSuspendReason] = useState("Weekly settlement overdue");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusCheckResult, setStatusCheckResult] = useState<string | null>(null);

  const [globalRate, setGlobalRate] = useState<string>("");
  const [applyToExisting, setApplyToExisting] = useState(false);
  const [rateEdits, setRateEdits] = useState<Record<string, string>>({});

  const [onboardForm, setOnboardForm] = useState({
    name: "",
    city: "Bharatpur",
    commission_rate: "3.00",
    status: "active" as "active" | "trial",
    upi_id: "",
    contact_phone: "",
    contact_email: "",
  });

  const [orderForm, setOrderForm] = useState({
    property_id: "",
    order_ref: "",
    base_total: "",
    payment_mode: "upi" as "upi" | "cash",
  });

  const [ledgerFilter, setLedgerFilter] = useState<"all" | "unpaid" | "settled">("all");

  const ledgerSummary = useMemo(() => {
    if (!data) return { upiUnpaid: 0, cashUnpaid: 0, totalUnpaid: 0, totalSettled: 0 };
    const unpaid = data.tapserve_ledger.filter((l) => l.status === "unpaid");
    const settled = data.tapserve_ledger.filter((l) => l.status === "settled");
    return {
      upiUnpaid: unpaid
        .filter((l) => l.payment_mode === "upi")
        .reduce((s, l) => s + Number(l.commission_amount), 0),
      cashUnpaid: unpaid
        .filter((l) => l.payment_mode === "cash")
        .reduce((s, l) => s + Number(l.commission_amount), 0),
      totalUnpaid: unpaid.reduce((s, l) => s + Number(l.commission_amount), 0),
      totalSettled: settled.reduce((s, l) => s + Number(l.commission_amount), 0),
    };
  }, [data]);

  function copyCode(key: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    notify("Copied to Clipboard", value);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  async function handleGlobalRateUpdate(e: React.FormEvent) {
    e.preventDefault();
    const numeric = Number(globalRate || data?.settings.global_commission_rate || 3);
    const res = await fetch("/api/tapserve/commission-global", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        global_commission_rate: numeric,
        apply_to_existing: applyToExisting,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Update Failed", json.error || "Invalid rate", "error");
      return;
    }
    setRateEdits({});
    notify(
      "Global Commission Updated",
      `Default rate is now ${json.newRate}%${applyToExisting ? " (applied to all properties)" : ""}.`
    );
    await refreshData();
  }

  async function handlePropertyRateSave(prop: Property) {
    const val = Number(rateEdits[prop.id] ?? prop.commission_rate);
    const res = await fetch("/api/tapserve/properties", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: prop.id, commission_rate: val }),
    });
    if (!res.ok) {
      notify("Override Failed", "Enter a valid rate between 0% and 50%", "error");
      return;
    }
    notify("Rate Overridden", `${prop.name} commission set to ${val}%`);
    await refreshData();
  }

  async function handleToggleKillSwitch(prop: Property, targetStatus: "active" | "suspended", reason?: string) {
    const res = await fetch("/api/tapserve/properties", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: prop.id,
        status: targetStatus,
        suspension_reason: targetStatus === "suspended" ? reason : null,
      }),
    });
    if (!res.ok) {
      notify("Kill Switch Failed", "Could not update property status.", "error");
      return;
    }
    setSuspendTarget(null);
    notify(
      targetStatus === "suspended" ? "Property Suspended" : "Property Activated",
      `${prop.name} is now ${targetStatus.toUpperCase()}.`,
      targetStatus === "suspended" ? "error" : "success",
      true
    );
    await refreshData();
  }

  async function handleOnboard(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/tapserve/properties", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...onboardForm,
        commission_rate: Number(onboardForm.commission_rate),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Onboarding Failed", json.error || "Check input fields.", "error");
      return;
    }
    setOnboardForm({
      name: "",
      city: "Bharatpur",
      commission_rate: String(data?.settings.global_commission_rate ?? 3),
      status: "active",
      upi_id: "",
      contact_phone: "",
      contact_email: "",
    });
    setOnboardOpen(false);
    notify(
      "Property Onboarded",
      `${json.property.name} (${json.property.property_code}) ready to sync.`,
      "success",
      true
    );
    await refreshData();
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/tapserve/ledger", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_order",
        property_id: orderForm.property_id || data?.properties[0]?.id,
        order_ref: orderForm.order_ref,
        base_total: Number(orderForm.base_total),
        payment_mode: orderForm.payment_mode,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Order Entry Failed", json.error || "Invalid order details", "error");
      return;
    }
    setOrderForm({ property_id: "", order_ref: "", base_total: "", payment_mode: "upi" });
    setOrderModalOpen(false);
    notify(
      "Order Logged",
      `Commission ₹${json.entry.commission_amount} calculated at ${json.entry.commission_rate_applied}%.`,
      "success",
      true
    );
    await refreshData();
  }

  async function handleSettleEntry(ledgerId: string) {
    const res = await fetch("/api/tapserve/ledger", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "settle", ledger_id: ledgerId }),
    });
    if (res.ok) {
      notify("Entry Settled", "Ledger commission marked as settled.");
      await refreshData();
    }
  }

  async function handleSettleProperty(propertyId: string, name: string) {
    const res = await fetch("/api/tapserve/ledger", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "settle_property", property_id: propertyId }),
    });
    if (res.ok) {
      notify("Weekly Settlement Cleared", `All unpaid entries for ${name} marked settled.`);
      await refreshData();
    }
  }

  async function testLiveKillSwitchApi(prop: Property) {
    const res = await fetch(
      `/api/public/property-status?propertyId=${encodeURIComponent(prop.property_code)}&syncCode=${encodeURIComponent(prop.sync_code)}`,
      { cache: "no-store" }
    );
    const json = await res.json();
    setStatusCheckResult(JSON.stringify(json, null, 2));
  }

  return (
    <AppShell
      title="TapServe Property & Commission Control"
      subtitle="Onboard hotels/cafes, override commission rates, trigger kill switches & reconcile weekly settlements"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          {/* Top Action & Global Commission Manager */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleGlobalRateUpdate}
              className="lg:col-span-2 glass-pink rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-11 w-11 rounded-2xl bg-[#8B1E3F] text-white flex items-center justify-center shadow">
                    <Sliders className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-[#6E142C]">
                      Global Dynamic Commission Manager
                    </h2>
                    <p className="text-xs text-[#6B5A60]">
                      Current Global Default:{" "}
                      <strong className="text-[#8B1E3F]">
                        {data.settings.global_commission_rate}%
                      </strong>{" "}
                      across future orders
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="50"
                      placeholder={String(data.settings.global_commission_rate)}
                      value={globalRate}
                      onChange={(e) => setGlobalRate(e.target.value)}
                      className="w-28 rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm font-bold text-[#1F171A]"
                    />
                    <Percent className="h-3.5 w-3.5 text-[#8B1E3F] absolute right-3 top-3" />
                  </div>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
                  >
                    Update Global Rate
                  </button>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#4A3B40] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyToExisting}
                  onChange={(e) => setApplyToExisting(e.target.checked)}
                  className="rounded accent-[#8B1E3F]"
                />
                Also overwrite custom commission rate on all existing properties
              </label>
            </form>

            {/* Settlement Split Card */}
            <div className="glass-card rounded-2xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B5A60]">
                  Weekly Settlement Split
                </h3>
                <Wallet className="h-4 w-4 text-[#8B1E3F]" />
              </div>
              <div className="grid grid-cols-2 gap-3 my-3">
                <div className="rounded-xl bg-[#FFF1F3] p-2.5">
                  <p className="text-[11px] text-[#6B5A60]">Unpaid UPI</p>
                  <p className="text-base font-extrabold text-[#8B1E3F]">
                    {formatINR(ledgerSummary.upiUnpaid)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#FFF1F3] p-2.5">
                  <p className="text-[11px] text-[#6B5A60]">Unpaid Cash</p>
                  <p className="text-base font-extrabold text-[#6E142C]">
                    {formatINR(ledgerSummary.cashUnpaid)}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#6B5A60]">
                  Settled Total: <strong>{formatINR(ledgerSummary.totalSettled)}</strong>
                </span>
                <span className="font-bold text-[#8B1E3F]">
                  Net Due: {formatINR(ledgerSummary.totalUnpaid)}
                </span>
              </div>
            </div>
          </div>

          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-extrabold text-[#1F171A] flex items-center gap-2">
              <Building2 className="h-5 w-5 text-[#8B1E3F]" />
              Onboarded Properties ({data.properties.length})
            </h2>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setOrderForm((f) => ({
                    ...f,
                    property_id: data.properties[0]?.id || "",
                    order_ref: `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
                  }));
                  setOrderModalOpen(true);
                }}
                className="rounded-xl border border-[#8B1E3F] text-[#8B1E3F] hover:bg-[#FFF1F3] px-3.5 py-2 text-xs font-bold"
              >
                + Log TapServe Order
              </button>
              <button
                onClick={() => {
                  setOnboardForm((f) => ({
                    ...f,
                    commission_rate: String(data.settings.global_commission_rate),
                  }));
                  setOnboardOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
              >
                <Plus className="h-4 w-4" />
                Onboard Hotel / Cafe
              </button>
            </div>
          </div>

          {/* Properties Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.properties.map((prop) => {
              const propUnpaid = data.tapserve_ledger
                .filter((l) => l.property_id === prop.id && l.status === "unpaid")
                .reduce((s, l) => s + Number(l.commission_amount), 0);

              return (
                <div
                  key={prop.id}
                  className={`glass-card rounded-2xl p-5 space-y-4 ${
                    prop.status === "suspended" ? "border-[#8B1E3F]/50 bg-[#FFF1F3]/40" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-extrabold text-[#1F171A]">{prop.name}</h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            prop.status === "active"
                              ? "bg-emerald-100 text-emerald-800"
                              : prop.status === "trial"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-[#8B1E3F] text-white"
                          }`}
                        >
                          {prop.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#6B5A60] mt-0.5">
                        {prop.city} • UPI: {prop.upi_id || "Not set"} • {prop.contact_phone || "—"}
                      </p>
                      {prop.status === "suspended" && prop.suspension_reason && (
                        <p className="text-xs font-semibold text-[#8B1E3F] mt-1">
                          Reason: {prop.suspension_reason}
                        </p>
                      )}
                    </div>

                    {/* 1-Click Kill Switch */}
                    {prop.status === "suspended" ? (
                      <button
                        onClick={() => handleToggleKillSwitch(prop, "active")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold shrink-0"
                      >
                        <Power className="h-3.5 w-3.5" />
                        Resume Active
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setSuspendTarget(prop);
                          setSuspendReason("Weekly settlement overdue");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3 py-1.5 text-xs font-bold shrink-0"
                      >
                        <Power className="h-3.5 w-3.5" />
                        Kill Switch
                      </button>
                    )}
                  </div>

                  {/* Property ID & Sync Code */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      onClick={() => copyCode(`id-${prop.id}`, prop.property_code)}
                      className="flex items-center justify-between rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-2 text-left hover:bg-[#FDE2E7]/60"
                    >
                      <div>
                        <p className="text-[10px] font-bold text-[#6B5A60]">PROPERTY_ID</p>
                        <p className="text-xs font-mono font-bold text-[#6E142C]">
                          {prop.property_code}
                        </p>
                      </div>
                      {copiedKey === `id-${prop.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#8B1E3F]" />
                      )}
                    </button>

                    <button
                      onClick={() => copyCode(`sync-${prop.id}`, prop.sync_code)}
                      className="flex items-center justify-between rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-2 text-left hover:bg-[#FDE2E7]/60"
                    >
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold text-[#6B5A60]">SYNC_CODE</p>
                        <p className="text-xs font-mono font-bold text-[#6E142C] truncate">
                          {prop.sync_code}
                        </p>
                      </div>
                      {copiedKey === `sync-${prop.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#8B1E3F] shrink-0" />
                      )}
                    </button>
                  </div>

                  {/* Per-Property Commission Override & Settlement */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#FFF1F3]">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#6B5A60]">Rate:</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="50"
                        value={rateEdits[prop.id] ?? String(prop.commission_rate)}
                        onChange={(e) =>
                          setRateEdits((prev) => ({ ...prev, [prop.id]: e.target.value }))
                        }
                        className="w-20 rounded-lg border border-[#FDE2E7] bg-white px-2.5 py-1 text-xs font-bold"
                      />
                      <button
                        onClick={() => handlePropertyRateSave(prop)}
                        className="rounded-lg bg-[#FFF1F3] border border-[#FDE2E7] hover:bg-[#FDE2E7] px-2.5 py-1 text-xs font-bold text-[#8B1E3F]"
                      >
                        Override %
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => testLiveKillSwitchApi(prop)}
                        className="rounded-lg border border-[#FDE2E7] px-2.5 py-1 text-[11px] font-semibold text-[#4A3B40] hover:bg-[#FFF1F3]"
                      >
                        Verify Live API
                      </button>
                      {propUnpaid > 0 && (
                        <button
                          onClick={() => handleSettleProperty(prop.id, prop.name)}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-bold"
                        >
                          Settle {formatINR(propUnpaid)}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {statusCheckResult && (
            <div className="glass-card rounded-2xl p-4 border border-[#8B1E3F]/30">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold text-[#8B1E3F] flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4" />
                  Live Response from GET /api/public/property-status
                </p>
                <button
                  onClick={() => setStatusCheckResult(null)}
                  className="text-xs text-[#6B5A60] hover:text-[#8B1E3F]"
                >
                  Dismiss
                </button>
              </div>
              <pre className="text-xs font-mono bg-[#FFF1F3] rounded-xl p-3 overflow-x-auto text-[#1F171A]">
                {statusCheckResult}
              </pre>
            </div>
          )}

          {/* Weekly Settlement Ledger */}
          <div className="glass-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-sm font-extrabold text-[#1F171A]">
                TapServe Commission Ledger
              </h2>
              <div className="flex items-center gap-1.5">
                {(["all", "unpaid", "settled"] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setLedgerFilter(tab)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize ${
                      ledgerFilter === tab
                        ? "bg-[#8B1E3F] text-white"
                        : "bg-[#FFF1F3] text-[#6E142C]"
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#FDE2E7] text-[#6B5A60]">
                    <th className="py-2.5 px-3">Order Ref</th>
                    <th className="py-2.5 px-3">Property</th>
                    <th className="py-2.5 px-3">Order Total</th>
                    <th className="py-2.5 px-3">Rate</th>
                    <th className="py-2.5 px-3">Commission</th>
                    <th className="py-2.5 px-3">Mode</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#FFF1F3]">
                  {data.tapserve_ledger
                    .filter((l) => ledgerFilter === "all" || l.status === ledgerFilter)
                    .map((entry) => {
                      const prop = data.properties.find((p) => p.id === entry.property_id);
                      return (
                        <tr key={entry.id} className="hover:bg-[#FFF1F3]/40">
                          <td className="py-2.5 px-3 font-mono font-bold text-[#1F171A]">
                            {entry.order_ref}
                          </td>
                          <td className="py-2.5 px-3 font-semibold">
                            {prop?.name || entry.property_id}
                          </td>
                          <td className="py-2.5 px-3">{formatINR(entry.base_total)}</td>
                          <td className="py-2.5 px-3">{entry.commission_rate_applied}%</td>
                          <td className="py-2.5 px-3 font-bold text-[#8B1E3F]">
                            {formatINR(entry.commission_amount)}
                          </td>
                          <td className="py-2.5 px-3 uppercase font-semibold">
                            {entry.payment_mode}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                entry.status === "settled"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-[#FFF1F3] text-[#8B1E3F]"
                              }`}
                            >
                              {entry.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {entry.status === "unpaid" ? (
                              <button
                                onClick={() => handleSettleEntry(entry.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-bold"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Mark Settled
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#6B5A60]">Cleared</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Onboard Property Modal */}
      {onboardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <form
            onSubmit={handleOnboard}
            className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              Onboard New TapServe Property
            </h3>
            <input
              required
              placeholder="Hotel / Cafe Name"
              value={onboardForm.name}
              onChange={(e) => setOnboardForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="City"
                value={onboardForm.city}
                onChange={(e) => setOnboardForm((f) => ({ ...f, city: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
              <input
                required
                type="number"
                step="0.1"
                placeholder="Commission %"
                value={onboardForm.commission_rate}
                onChange={(e) =>
                  setOnboardForm((f) => ({ ...f, commission_rate: e.target.value }))
                }
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="UPI ID"
                value={onboardForm.upi_id}
                onChange={(e) => setOnboardForm((f) => ({ ...f, upi_id: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
              <input
                placeholder="Contact Phone"
                value={onboardForm.contact_phone}
                onChange={(e) =>
                  setOnboardForm((f) => ({ ...f, contact_phone: e.target.value }))
                }
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <input
              type="email"
              placeholder="Contact Email (optional)"
              value={onboardForm.contact_email}
              onChange={(e) =>
                setOnboardForm((f) => ({ ...f, contact_email: e.target.value }))
              }
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setOnboardOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60] hover:bg-[#FFF1F3]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold"
              >
                Generate IDs & Onboard
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Suspend Reason Modal */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-4">
            <h3 className="text-base font-extrabold text-[#8B1E3F]">
              Activate Kill Switch — {suspendTarget.name}
            </h3>
            <p className="text-xs text-[#6B5A60]">
              Client TapServe apps polling <code>/api/public/property-status</code> will immediately lock ordering and display this reason.
            </p>
            <input
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="Reason (e.g. Weekly settlement overdue)"
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setSuspendTarget(null)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                onClick={() =>
                  handleToggleKillSwitch(suspendTarget, "suspended", suspendReason)
                }
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold"
              >
                Confirm Suspend
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Log TapServe Order Modal */}
      {orderModalOpen && data && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateOrder}
            className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              Log TapServe Order to Ledger
            </h3>
            <select
              value={orderForm.property_id}
              onChange={(e) => setOrderForm((f) => ({ ...f, property_id: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            >
              {data.properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.commission_rate}%)
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Order Reference (e.g. ORD-AM-9045)"
              value={orderForm.order_ref}
              onChange={(e) => setOrderForm((f) => ({ ...f, order_ref: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                type="number"
                min="1"
                placeholder="Order Total (₹)"
                value={orderForm.base_total}
                onChange={(e) => setOrderForm((f) => ({ ...f, base_total: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
              <select
                value={orderForm.payment_mode}
                onChange={(e) =>
                  setOrderForm((f) => ({ ...f, payment_mode: e.target.value as "upi" | "cash" }))
                }
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              >
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setOrderModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold"
              >
                Record Order
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
