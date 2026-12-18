"use client";

import React, { useState } from "react";
import Link from "next/link";
import { FileSpreadsheet, FileText, Film, Megaphone, Plus, Printer, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook } from "@/lib/exportUtils";
import { BrandBoostClient } from "@/types/vault";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

export default function BrandBoostPage() {
  const { data, loading, refreshData, notify } = useVault();
  const [modalOpen, setModalOpen] = useState(false);
  const [noteEdits, setNoteEdits] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    client_name: "",
    business_name: "",
    monthly_retainer: "25000",
    meta_ad_spend: "20000",
    google_ad_spend: "10000",
    reels_committed: "12",
    reels_delivered: "0",
    roas: "3.5",
    campaign_notes: "",
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/brandboost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        monthly_retainer: Number(form.monthly_retainer),
        meta_ad_spend: Number(form.meta_ad_spend),
        google_ad_spend: Number(form.google_ad_spend),
        reels_committed: Number(form.reels_committed),
        reels_delivered: Number(form.reels_delivered),
        roas: Number(form.roas),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Save Failed", json.error || "Check input fields", "error");
      return;
    }
    setModalOpen(false);
    setForm({
      client_name: "",
      business_name: "",
      monthly_retainer: "25000",
      meta_ad_spend: "20000",
      google_ad_spend: "10000",
      reels_committed: "12",
      reels_delivered: "0",
      roas: "3.5",
      campaign_notes: "",
    });
    notify("BrandBoost Client Added", `${json.client.business_name} onboarded.`);
    await refreshData();
  }

  async function incrementReel(client: BrandBoostClient) {
    const nextDelivered = Math.min(client.reels_committed, client.reels_delivered + 1);
    const res = await fetch("/api/brandboost", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: client.id, reels_delivered: nextDelivered }),
    });
    if (res.ok) {
      notify("Reel Logged", `${client.business_name}: ${nextDelivered}/${client.reels_committed}`);
      await refreshData();
    }
  }

  async function saveNotes(client: BrandBoostClient) {
    const text = noteEdits[client.id] ?? client.campaign_notes;
    const res = await fetch("/api/brandboost", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: client.id, campaign_notes: text }),
    });
    if (res.ok) {
      notify("Campaign Notes Saved", client.business_name);
      await refreshData();
    }
  }

  async function handleExport(format: "xlsx" | "pdf", single?: BrandBoostClient) {
    if (!data) return;
    const list = single ? [single] : data.brandboost_clients;
    const rows = list.map((c) => [
      c.business_name,
      c.client_name,
      c.monthly_retainer,
      c.meta_ad_spend,
      c.google_ad_spend,
      `${c.roas}x`,
      c.reels_delivered,
      c.reels_committed,
      c.status.toUpperCase(),
      c.campaign_notes,
    ]);

    const sheet = {
      name: "BrandBoost Retainers",
      headers: [
        "Business",
        "Client",
        "Retainer (INR)",
        "Meta Spend (INR)",
        "Google Spend (INR)",
        "ROAS",
        "Reels Delivered",
        "Reels Committed",
        "Status",
        "Campaign Notes",
      ],
      rows,
    };

    const scopeLabel = single ? single.business_name : "All BrandBoost Clients";

    if (format === "xlsx") {
      await exportExcelWorkbook({
        filename: single
          ? `BrandBoost-${single.business_name.replace(/\s+/g, "-")}`
          : "BrandBoost-All-Clients",
        reportTitle: `BrandBoost Report — ${scopeLabel}`,
        settings: data.settings,
        sheets: [sheet],
        audit: { vertical: "BrandBoost", scope: scopeLabel, rowCount: rows.length },
      });
      notify("Excel Exported", `${scopeLabel} (.xlsx) downloaded.`);
    } else {
      const totalAdSpend = list.reduce(
        (s, c) => s + Number(c.meta_ad_spend) + Number(c.google_ad_spend),
        0
      );
      await exportBrandedPdfReport({
        title: "BrandBoost Retainers & Ads Report",
        subtitle: scopeLabel,
        settings: data.settings,
        summaryChips: [
          { label: "Accounts", value: String(list.length) },
          { label: "Total Ad Spend", value: formatINR(totalAdSpend) },
        ],
        sections: [sheet],
        audit: { vertical: "BrandBoost", scope: scopeLabel, rowCount: rows.length },
      });
    }
    await refreshData();
  }

  return (
    <AppShell
      title="BrandBoost Retainers & Ads"
      subtitle="Social media retainers, Meta & Google ad spend, ROAS & monthly reel deliverables"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#6B5A60]">
              {data.brandboost_clients.length} Retainer Accounts
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => handleExport("xlsx")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] hover:bg-[#FDE2E7] px-3 py-2 text-xs font-bold text-[#6E142C]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#8B1E3F]" />
                Export Excel
              </button>
              <button
                onClick={() => handleExport("pdf")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] hover:bg-[#FDE2E7] px-3 py-2 text-xs font-bold text-[#6E142C]"
              >
                <Printer className="h-3.5 w-3.5 text-[#8B1E3F]" />
                Export PDF
              </button>
              <button
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
              >
                <Plus className="h-4 w-4" />
                Add BrandBoost Client
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {data.brandboost_clients.map((c) => {
              const reelPct =
                c.reels_committed > 0
                  ? Math.min(100, Math.round((c.reels_delivered / c.reels_committed) * 100))
                  : 100;

              return (
                <div key={c.id} className="glass-card rounded-2xl p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-extrabold text-[#1F171A]">{c.business_name}</h3>
                      <p className="text-xs text-[#6B5A60]">
                        {c.client_name} • Retainer{" "}
                        <strong className="text-[#8B1E3F]">
                          {formatINR(c.monthly_retainer)}/mo
                        </strong>
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-2.5 py-0.5 text-xs font-extrabold text-[#8B1E3F]">
                      <TrendingUp className="h-3.5 w-3.5" />
                      {c.roas}x ROAS
                    </span>
                  </div>

                  {/* Ad Spend Split */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl bg-[#FFF1F3]/75 p-2.5">
                      <p className="text-[10px] font-bold text-[#6B5A60]">META AD SPEND</p>
                      <p className="text-sm font-extrabold text-[#1F171A]">
                        {formatINR(c.meta_ad_spend)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#FFF1F3]/75 p-2.5">
                      <p className="text-[10px] font-bold text-[#6B5A60]">GOOGLE AD SPEND</p>
                      <p className="text-sm font-extrabold text-[#1F171A]">
                        {formatINR(c.google_ad_spend)}
                      </p>
                    </div>
                  </div>

                  {/* Reels Progress */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#4A3B40] flex items-center gap-1.5">
                        <Film className="h-3.5 w-3.5 text-[#8B1E3F]" />
                        Reels Delivered
                      </span>
                      <span className="font-extrabold text-[#8B1E3F]">
                        {c.reels_delivered} / {c.reels_committed}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[#FFF1F3] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#8B1E3F] to-[#6E142C]"
                        style={{ width: `${reelPct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap justify-between items-center gap-1.5 pt-1">
                      <button
                        onClick={() => incrementReel(c)}
                        disabled={c.reels_delivered >= c.reels_committed}
                        className="rounded-lg bg-[#FFF1F3] hover:bg-[#FDE2E7] disabled:opacity-50 px-2.5 py-1 text-[11px] font-bold text-[#8B1E3F]"
                      >
                        +1 Reel
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleExport("xlsx", c)}
                          className="rounded-lg bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-1 text-[11px] font-bold text-[#6E142C]"
                        >
                          .xlsx
                        </button>
                        <button
                          onClick={() => handleExport("pdf", c)}
                          className="rounded-lg bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-1 text-[11px] font-bold text-[#6E142C]"
                        >
                          PDF
                        </button>
                        <Link
                          href={`/billing?vertical=brandboost&client=${encodeURIComponent(c.client_name)}&business=${encodeURIComponent(c.business_name)}&amount=${c.monthly_retainer}`}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6E142C] hover:underline"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Bill
                        </Link>
                      </div>
                    </div>
                  </div>

                  {/* Campaign Notes */}
                  <div className="space-y-1.5 pt-2 border-t border-[#FFF1F3]">
                    <label className="text-[11px] font-bold text-[#6B5A60] flex items-center gap-1">
                      <Megaphone className="h-3 w-3 text-[#8B1E3F]" />
                      Campaign Notes
                    </label>
                    <textarea
                      rows={2}
                      value={noteEdits[c.id] ?? c.campaign_notes}
                      onChange={(e) =>
                        setNoteEdits((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      className="w-full rounded-xl border border-[#FDE2E7] bg-white p-2 text-xs text-[#1F171A]"
                    />
                    <button
                      onClick={() => saveNotes(c)}
                      className="rounded-lg bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3 py-1 text-[11px] font-bold"
                    >
                      Save Notes
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">New BrandBoost Client</h3>
            <input
              required
              placeholder="Client Contact Name"
              value={form.client_name}
              onChange={(e) => setForm((f) => ({ ...f, client_name: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Brand / Business Name"
              value={form.business_name}
              onChange={(e) => setForm((f) => ({ ...f, business_name: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                type="number"
                placeholder="Monthly Retainer ₹"
                value={form.monthly_retainer}
                onChange={(e) => setForm((f) => ({ ...f, monthly_retainer: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
              <input
                required
                type="number"
                step="0.1"
                placeholder="ROAS (e.g. 4.2)"
                value={form.roas}
                onChange={(e) => setForm((f) => ({ ...f, roas: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                placeholder="Meta Ad Spend ₹"
                value={form.meta_ad_spend}
                onChange={(e) => setForm((f) => ({ ...f, meta_ad_spend: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Google Ad Spend ₹"
                value={form.google_ad_spend}
                onChange={(e) => setForm((f) => ({ ...f, google_ad_spend: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                placeholder="Reels Committed"
                value={form.reels_committed}
                onChange={(e) => setForm((f) => ({ ...f, reels_committed: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Reels Delivered"
                value={form.reels_delivered}
                onChange={(e) => setForm((f) => ({ ...f, reels_delivered: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <textarea
              rows={2}
              placeholder="Campaign notes..."
              value={form.campaign_notes}
              onChange={(e) => setForm((f) => ({ ...f, campaign_notes: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold"
              >
                Save Retainer
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
