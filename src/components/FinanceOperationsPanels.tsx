"use client";

import React, { useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  useEffect as useReactEffect,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  Check,
  CheckCircle2,
  Copy,
  Fuel,
  Link2,
  Loader2,
  Mail,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { calculateInternalRevenueSplit } from "@/lib/revenueSplit";
import { useVault } from "./VaultProvider";
import { TeamMember, VerticalType } from "@/types/vault";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

const TEAM_MEMBERS: TeamMember[] = [
  "Tarun Singh",
  "Krishna Lodhi",
  "Dinesh Suman",
  "Anirudh Singh",
  "Prince",
];

export function AgencyFundAndPayoutsPanel() {
  const { data, session, refreshData, notify } = useVault();
  const [splitVertical, setSplitVertical] = useState<VerticalType>("brandboost");
  const [splitGross, setSplitGross] = useState("15000");
  const [splitRef, setSplitRef] = useState("");
  const [savingBatch, setSavingBatch] = useState(false);

  const [manualPayout, setManualPayout] = useState({
    member_name: "Anirudh Singh" as TeamMember,
    payout_type: "salary" as "commission" | "salary" | "reimbursement" | "bonus",
    vertical: "brandboost" as VerticalType | "general",
    amount: "",
    notes: "",
  });
  const [savingManual, setSavingManual] = useState(false);
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});

  const previewSplit = useMemo(() => {
    const gross = Math.max(0, Number(splitGross) || 0);
    return calculateInternalRevenueSplit(splitVertical, gross);
  }, [splitVertical, splitGross]);

  const agencyFundTotal = useMemo(() => {
    const entries = data?.cashbook_entries || [];
    if (entries.length === 0) return 0;
    return entries
      .filter((e) => e.category === "Agency Fund" && e.entry_type === "income")
      .reduce((s, e) => s + Number(e.amount || 0), 0);
  }, [data]);

  async function handleDeletePayout(id: string) {
    const res = await fetch(`/api/payouts/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("Delete Failed", json.error || "Could not delete payout entry.", "error");
      return;
    }
    notify("Payout Deleted", "Entry removed and logged to audit trail.");
    await refreshData();
  }

  async function handleGenerateSplitBatch(e: React.FormEvent) {
    e.preventDefault();
    const gross = Number(splitGross);
    if (!gross || gross <= 0) {
      notify("Invalid Amount", "Enter a positive client payment amount.", "error");
      return;
    }
    setSavingBatch(true);
    try {
      const res = await fetch("/api/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_vertical_split",
          vertical: splitVertical,
          gross_amount: gross,
          reference: splitRef || `${splitVertical.toUpperCase()} Collection`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to log split.");
      notify(
        "20% Agency Fund + Splits Saved",
        `Reserved ₹${previewSplit.agencyFundAmount.toLocaleString("en-IN")} + queued ${previewSplit.memberAllocations.length} team payouts.`
      );
      setSplitRef("");
      await refreshData();
    } catch (err) {
      notify("Split Failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setSavingBatch(false);
    }
  }

  async function handleCreateManualPayout(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(manualPayout.amount);
    if (!amt || amt <= 0) {
      notify("Invalid Amount", "Enter payout amount > ₹0.", "error");
      return;
    }
    setSavingManual(true);
    try {
      const res = await fetch("/api/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...manualPayout,
          amount: amt,
          gross_reference_amount: 0,
          agency_fund_cut: 0,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create payout.");
      notify("Payout Recorded", `Queued ₹${amt.toLocaleString("en-IN")} for ${manualPayout.member_name}`);
      setManualPayout((p) => ({ ...p, amount: "", notes: "" }));
      await refreshData();
    } catch (err) {
      notify("Payout Error", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setSavingManual(false);
    }
  }

  async function handleUpdatePayoutStatus(id: string, status: "approved" | "paid") {
    const res = await fetch("/api/payouts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        status,
        utr_ref: utrInputs[id] || undefined,
        sync_cashbook: true,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Update Failed", json.error || "Not permitted.", "error");
      return;
    }
    notify("Payout Updated", status === "paid" ? "Marked Paid & synced to Cashbook." : "Approved by Super Admin.");
    await refreshData();
  }

  const payouts = data?.payout_records || [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-3xl bg-gradient-to-br from-[#8B1E3F] to-[#6E142C] text-white p-5 shadow-md">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#FDE2E7]">
            20% Agency Fund Reserve (Confidential)
          </p>
          <p className="text-3xl font-black mt-2">{formatINR(agencyFundTotal)}</p>
          <p className="text-xs text-[#FDE2E7] mt-1">
            Retained 20% off every incoming vertical payment for ops, tools &amp; scale.
          </p>
        </div>

        <div className="lg:col-span-2 rounded-3xl bg-white/95 border border-[#FDE2E7] p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-extrabold text-[#6E142C]">
                Internal Revenue Split Calculator (Vault Only)
              </h3>
              <p className="text-[11px] text-[#6B5A60]">
                WebCraft 20/80 • BrandBoost 20/40/20/20 • TapServe 20 + 16×5
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 text-[#8B1E3F]" />
          </div>

          <form onSubmit={handleGenerateSplitBatch} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
                Vertical
              </label>
              <select
                value={splitVertical}
                onChange={(e) => setSplitVertical(e.target.value as VerticalType)}
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-bold"
              >
                <option value="brandboost">BrandBoost</option>
                <option value="webcraft">WebCraft</option>
                <option value="tapserve">TapServe</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
                Gross Received (₹)
              </label>
              <input
                type="number"
                required
                value={splitGross}
                onChange={(e) => setSplitGross(e.target.value)}
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
                Client / Ref
              </label>
              <input
                type="text"
                placeholder="Client or Invoice #"
                value={splitRef}
                onChange={(e) => setSplitRef(e.target.value)}
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={savingBatch}
              className="rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
            >
              {savingBatch ? "Logging..." : "Post Fund + Payouts"}
            </button>
          </form>

          <div className="mt-4 flex flex-wrap gap-2">
            <span className="rounded-xl bg-[#6E142C] text-white px-3 py-1.5 text-xs font-bold">
              Agency Fund (20%): {formatINR(previewSplit.agencyFundAmount)}
            </span>
            {previewSplit.memberAllocations.map((a) => (
              <span
                key={a.memberName}
                className="rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-1.5 text-xs font-bold text-[#6E142C]"
              >
                {a.memberName} ({a.percentage}%): {formatINR(a.amount)}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Add Manual Salary / Reimbursement */}
      <form
        onSubmit={handleCreateManualPayout}
        className="rounded-3xl bg-white/95 border border-[#FDE2E7] p-5 shadow-sm grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
      >
        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
            Team Member
          </label>
          <select
            value={manualPayout.member_name}
            onChange={(e) =>
              setManualPayout((p) => ({ ...p, member_name: e.target.value as TeamMember }))
            }
            className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-bold"
          >
            {TEAM_MEMBERS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
            Type
          </label>
          <select
            value={manualPayout.payout_type}
            onChange={(e) =>
              setManualPayout((p) => ({
                ...p,
                payout_type: e.target.value as "commission" | "salary" | "reimbursement" | "bonus",
              }))
            }
            className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-bold"
          >
            <option value="salary">Salary / Retainer</option>
            <option value="commission">Commission</option>
            <option value="reimbursement">Reimbursement</option>
            <option value="bonus">Bonus</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
            Amount (₹)
          </label>
          <input
            type="number"
            required
            placeholder="5000"
            value={manualPayout.amount}
            onChange={(e) => setManualPayout((p) => ({ ...p, amount: e.target.value }))}
            className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-bold"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
            Notes
          </label>
          <input
            type="text"
            placeholder="Month / shoot ref..."
            value={manualPayout.notes}
            onChange={(e) => setManualPayout((p) => ({ ...p, notes: e.target.value }))}
            className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs"
          />
        </div>
        <button
          type="submit"
          disabled={savingManual}
          className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5"
        >
          <Plus className="h-3.5 w-3.5" />
          Queue Payout
        </button>
      </form>

      {/* Payouts Approval & Settlement Ledger */}
      <div className="rounded-3xl bg-white/95 border border-[#FDE2E7] overflow-hidden shadow-sm">
        <div className="px-5 py-3.5 border-b border-[#FFF1F3] flex items-center justify-between">
          <span className="text-xs font-extrabold text-[#6E142C] flex items-center gap-2">
            <Users className="h-4 w-4 text-[#8B1E3F]" />
            Team Payouts &amp; Salaries Ledger ({payouts.length})
          </span>
        </div>
        <div className="divide-y divide-[#FFF1F3]">
          {payouts.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#6B5A60]">
              No team payout entries yet. Use the Split Calculator above to generate allocations.
            </p>
          ) : (
            payouts.map((p) => (
              <div
                key={p.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FFF9FA]"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-extrabold text-[#1F171A]">{p.member_name}</span>
                    <span className="rounded-full bg-[#FFF1F3] px-2 py-0.5 text-[10px] font-bold uppercase text-[#8B1E3F]">
                      {p.payout_type} • {p.vertical}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        p.status === "paid"
                          ? "bg-emerald-100 text-emerald-800"
                          : p.status === "approved"
                            ? "bg-blue-100 text-blue-800"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#5E4A51]">{p.notes || "Payout entry"}</p>
                  {p.utr_ref && (
                    <p className="text-[11px] font-mono text-emerald-700">UTR: {p.utr_ref}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-black text-[#6E142C] mr-2">
                    {formatINR(p.amount)}
                  </span>
                  {p.status === "pending" && session.role === "super_admin" && (
                    <button
                      type="button"
                      onClick={() => handleUpdatePayoutStatus(p.id, "approved")}
                      className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-bold"
                    >
                      Approve
                    </button>
                  )}
                  {p.status !== "paid" && (
                    <>
                      <input
                        type="text"
                        placeholder="UTR / Ref"
                        value={utrInputs[p.id] || ""}
                        onChange={(e) =>
                          setUtrInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        className="w-28 rounded-xl border border-[#FDE2E7] px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdatePayoutStatus(p.id, "paid")}
                        className="min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold"
                      >
                        Mark Paid
                      </button>
                    </>
                  )}
                  {(session.role === "super_admin" || session.role === "account_manager") && (
                    <button
                      type="button"
                      onClick={() => handleDeletePayout(p.id)}
                      className="min-h-[42px] rounded-xl p-2 text-[#8B1E3F] hover:bg-[#FFF1F3] border border-[#FDE2E7]"
                      title="Delete Payout Record"
                      aria-label="Delete Payout Record"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function BikePetrolLogPanel() {
  const { data, refreshData, notify } = useVault();
  const [form, setForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    rider: "Krishna Lodhi" as TeamMember,
    start_km: "",
    end_km: "",
    petrol_inr: "",
    purpose: "",
    sync_cashbook: true,
  });
  const [saving, setSaving] = useState(false);

  const logs = data?.bike_petrol_logs || [];
  const totalKm = logs.reduce((s, l) => s + Number(l.total_km || 0), 0);
  const totalPetrol = logs.reduce((s, l) => s + Number(l.petrol_inr || 0), 0);
  const previewTotalKm = Math.max(0, Number(form.end_km || 0) - Number(form.start_km || 0));

  async function handleSaveLog(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/petrol-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save log.");
      notify(
        "Bike Log Recorded",
        `${json.log.rider}: ${json.log.total_km} km • ₹${json.log.petrol_inr}`
      );
      setForm((f) => ({ ...f, start_km: "", end_km: "", petrol_inr: "", purpose: "" }));
      await refreshData();
    } catch (err) {
      notify("Save Failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/petrol-logs/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      notify("Deleted", "Petrol log removed.");
      await refreshData();
    } else {
      const json = await res.json().catch(() => ({}));
      notify("Delete Failed", json.error || "Could not remove petrol log.", "error");
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-3xl bg-white/95 border border-[#FDE2E7] p-5 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-[#6B5A60]">Total Running KM</p>
          <p className="text-2xl font-black text-[#6E142C] mt-1">{totalKm.toFixed(1)} km</p>
        </div>
        <div className="rounded-3xl bg-white/95 border border-[#FDE2E7] p-5 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-[#6B5A60]">Total Petrol Spend</p>
          <p className="text-2xl font-black text-[#8B1E3F] mt-1">{formatINR(totalPetrol)}</p>
        </div>
        <div className="rounded-3xl bg-white/95 border border-[#FDE2E7] p-5 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-[#6B5A60]">Cost per KM</p>
          <p className="text-2xl font-black text-[#1F171A] mt-1">
            {totalKm > 0 ? `₹${(totalPetrol / totalKm).toFixed(2)}/km` : "—"}
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSaveLog}
        className="rounded-3xl bg-white/95 border border-[#FDE2E7] p-5 shadow-sm space-y-4"
      >
        <div className="flex items-center gap-2">
          <Fuel className="h-4 w-4 text-[#8B1E3F]" />
          <h3 className="text-sm font-extrabold text-[#6E142C]">
            Log Bike Petrol &amp; Running KM (Internal Accounts Only)
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
          <div>
            <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">Date</label>
            <input
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">Rider</label>
            <select
              value={form.rider}
              onChange={(e) => setForm((f) => ({ ...f, rider: e.target.value as TeamMember }))}
              className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-bold"
            >
              {TEAM_MEMBERS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
              Start KM
            </label>
            <input
              type="number"
              step="0.1"
              required
              placeholder="12400"
              value={form.start_km}
              onChange={(e) => setForm((f) => ({ ...f, start_km: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
              End KM
            </label>
            <input
              type="number"
              step="0.1"
              required
              placeholder="12438"
              value={form.end_km}
              onChange={(e) => setForm((f) => ({ ...f, end_km: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
              Petrol (₹)
            </label>
            <input
              type="number"
              required
              placeholder="200"
              value={form.petrol_inr}
              onChange={(e) => setForm((f) => ({ ...f, petrol_inr: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-bold"
            />
          </div>
          <div className="text-xs font-bold text-[#6E142C] py-2">
            Run: <span className="text-sm">{previewTotalKm.toFixed(1)} km</span>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
          <input
            type="text"
            required
            placeholder="Linked Shoot / Client Errand / Bharatpur Visit..."
            value={form.purpose}
            onChange={(e) => setForm((f) => ({ ...f, purpose: e.target.value }))}
            className="w-full sm:flex-1 sm:min-w-[220px] rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2.5 text-xs"
          />
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#5E4A51]">
            <input
              type="checkbox"
              checked={form.sync_cashbook}
              onChange={(e) => setForm((f) => ({ ...f, sync_cashbook: e.target.checked }))}
              className="accent-[#8B1E3F]"
            />
            Sync to Cashbook (&ldquo;Bike Petrol&rdquo;)
          </label>
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-5 py-2.5 text-xs font-bold shadow disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {saving ? "Saving..." : "Save Petrol Log"}
          </button>
        </div>
      </form>

      <div className="rounded-3xl bg-white/95 border border-[#FDE2E7] overflow-hidden shadow-sm">
        <div className="divide-y divide-[#FFF1F3]">
          {logs.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#6B5A60]">
              No bike petrol entries recorded yet.
            </p>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-[#1F171A]">{l.rider}</span>
                    <span className="rounded-full bg-[#FFF1F3] px-2 py-0.5 text-[10px] font-bold text-[#6E142C]">
                      {l.date}
                    </span>
                    <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      {l.total_km} km ({l.start_km} → {l.end_km})
                    </span>
                  </div>
                  <p className="text-xs text-[#5E4A51] mt-0.5">
                    {l.purpose} • Recorded by {l.recorded_by}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-base font-black text-[#8B1E3F]">
                    {formatINR(l.petrol_inr)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDelete(l.id)}
                    className="rounded-xl p-1.5 text-[#8B1E3F] hover:bg-[#FFF1F3]"
                    title="Delete Log"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function CustomUpiLinkPanel() {
  const { data, permissions, refreshData, notify } = useVault();
  const searchParams = useSearchParams();
  const [form, setForm] = useState({
    client_name: "",
    client_phone: "",
    client_email: "",
    service_label: "",
    vertical: "webcraft" as VerticalType,
    amount: "",
  });

  useReactEffect(() => {
    const svc = searchParams.get("service");
    const amt = searchParams.get("amount");
    const vert = searchParams.get("vertical");
    if (svc || amt || vert) {
      setForm((f) => ({
        ...f,
        service_label: svc || f.service_label,
        amount: amt || f.amount,
        vertical:
          vert === "tapserve" || vert === "brandboost" || vert === "webcraft"
            ? vert
            : f.vertical,
      }));
    }
  }, [searchParams]);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});

  const links = data?.custom_upi_links || [];

  async function handleGenerateLink(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/upi-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          amount: Number(form.amount),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to generate link.");
      notify(
        "Custom UPI Link & QR Ready",
        `Generated ${json.link.reference_no} for ₹${Number(json.link.amount).toLocaleString("en-IN")}`
      );
      setForm({
        client_name: "",
        client_phone: "",
        client_email: "",
        service_label: "",
        vertical: "webcraft",
        amount: "",
      });
      await refreshData();
    } catch (err) {
      notify("Generation Error", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifySettle(id: string) {
    const res = await fetch("/api/upi-links", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        status: "settled",
        utr_ref: utrInputs[id] || "UPI-VERIFIED",
        sync_cashbook: true,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Verification Failed", json.error || "Not permitted.", "error");
      return;
    }
    notify("Payment Verified & Settled", "Synced automatically to Cashbook Income.");
    await refreshData();
  }

  return (
    <div className="space-y-6">
      {permissions.canGenerateCustomUpiLink && (
        <form
          onSubmit={handleGenerateLink}
          className="rounded-3xl bg-white/95 border border-[#FDE2E7] p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-[#8B1E3F]" />
              <h3 className="text-sm font-extrabold text-[#6E142C]">
                Vault-Only Custom Amount UPI Link &amp; QR Generator (No Razorpay)
              </h3>
            </div>
            <span className="text-[11px] font-mono font-bold text-[#8B1E3F]">
              VPA: {data?.settings.default_upi_vpa || "tarun.8240@ptyes"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
                Client Name *
              </label>
              <input
                required
                placeholder="Client or Business Name"
                value={form.client_name}
                onChange={(e) => setForm((f) => ({ ...f, client_name: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
                Custom Service / Milestone *
              </label>
              <input
                required
                placeholder="e.g. 50% Advance — Business Website"
                value={form.service_label}
                onChange={(e) => setForm((f) => ({ ...f, service_label: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
                Exact Amount (₹) *
              </label>
              <input
                required
                type="number"
                min={1}
                placeholder="4999"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-bold text-[#8B1E3F]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
                Vertical
              </label>
              <select
                value={form.vertical}
                onChange={(e) =>
                  setForm((f) => ({ ...f, vertical: e.target.value as VerticalType }))
                }
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs font-bold"
              >
                <option value="webcraft">WebCraft</option>
                <option value="brandboost">BrandBoost</option>
                <option value="tapserve">TapServe</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
                Phone / WhatsApp
              </label>
              <input
                placeholder="9876543210"
                value={form.client_phone}
                onChange={(e) => setForm((f) => ({ ...f, client_phone: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-1">
                Email (Optional)
              </label>
              <input
                type="email"
                placeholder="client@gmail.com"
                value={form.client_email}
                onChange={(e) => setForm((f) => ({ ...f, client_email: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
              <span>{saving ? "Generating..." : "Generate UPI Link + QR"}</span>
            </button>
          </div>
        </form>
      )}

      {/* Active & Verified Links */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {links.length === 0 ? (
          <div className="md:col-span-2 rounded-3xl bg-white/95 border border-[#FDE2E7] p-8 text-center text-xs text-[#6B5A60]">
            No custom UPI payment links generated yet.
          </div>
        ) : (
          links.map((link) => {
            const digitsPhone = (link.client_phone || "").replace(/\D/g, "").slice(-10);
            const waText = encodeURIComponent(
              `Namaste ${link.client_name} ji!\n\nPlease complete payment of *₹${Number(link.amount).toLocaleString("en-IN")}* for *${link.service_label}* (Ref: ${link.reference_no}).\n\nPay via UPI QR or Direct App Link:\n${link.share_url}\n\n— TK Web Solutions`
            );
            return (
              <div
                key={link.id}
                className="rounded-3xl bg-white/95 border border-[#FDE2E7] p-5 shadow-sm flex flex-col sm:flex-row gap-4 justify-between"
              >
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-extrabold text-[#6E142C]">
                      {link.reference_no}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        link.status === "settled" || link.status === "verified"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {link.status}
                    </span>
                  </div>
                  <p className="text-sm font-extrabold text-[#1F171A]">{link.client_name}</p>
                  <p className="text-xs text-[#5E4A51]">{link.service_label}</p>
                  <p className="text-xl font-black text-[#8B1E3F]">
                    {formatINR(link.amount)}
                  </p>
                  <p className="text-[11px] text-[#6B5A60]">
                    Generated by {link.created_by}
                    {link.utr_ref ? ` • UTR: ${link.utr_ref}` : ""}
                  </p>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(link.share_url);
                        setCopiedId(link.id);
                        notify("Copied", "Official UPI payment link copied.");
                        setTimeout(() => setCopiedId(null), 1800);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] px-2.5 py-1.5 text-[11px] font-bold text-[#6E142C]"
                    >
                      {copiedId === link.id ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedId === link.id ? "Copied Link" : "Copy Link"}
                    </button>
                    <a
                      href={
                        digitsPhone
                          ? `https://wa.me/91${digitsPhone}?text=${waText}`
                          : `https://wa.me/?text=${waText}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-2.5 py-1.5 text-[11px] font-bold"
                    >
                      WhatsApp Link
                    </a>
                    {link.client_email && (
                      <a
                        href={`mailto:${link.client_email}?subject=${encodeURIComponent(
                          `Payment Link: ${link.service_label} (${formatINR(link.amount)}) | TK Web Solutions`
                        )}&body=${waText}`}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#6E142C]"
                      >
                        <Mail className="h-3 w-3" />
                        Email Link
                      </a>
                    )}
                  </div>

                  {permissions.canVerifyOrSettlePayments && link.status === "pending" && (
                    <div className="flex items-center gap-2 pt-2">
                      <input
                        type="text"
                        placeholder="Enter UTR Ref"
                        value={utrInputs[link.id] || ""}
                        onChange={(e) =>
                          setUtrInputs((prev) => ({ ...prev, [link.id]: e.target.value }))
                        }
                        className="w-32 rounded-xl border border-[#FDE2E7] px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleVerifySettle(link.id)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#8B1E3F] text-white px-3 py-1.5 text-xs font-bold"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Verify &amp; Settle
                      </button>
                    </div>
                  )}
                </div>

                <div className="shrink-0 flex flex-col items-center justify-center rounded-2xl border border-[#FDE2E7] bg-[#FFF8F9] p-3">
                  <QRCodeSVG value={link.upi_uri} size={112} level="M" includeMargin />
                  <span className="mt-1 text-[10px] font-bold text-[#6E142C]">
                    Dynamic UPI QR
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
