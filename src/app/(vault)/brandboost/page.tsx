"use client";

import React, { useState } from "react";
import {
  Eye,
  FileSpreadsheet,
  Film,
  IndianRupee,
  Megaphone,
  Pencil,
  Plus,
  Printer,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ClientCommunicationActions } from "@/components/ClientCommunicationActions";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import { PaymentInputPayload, RecordPaymentModal } from "@/components/RecordPaymentModal";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook } from "@/lib/exportUtils";
import { brandboostToInvoice } from "@/lib/messaging";
import { BrandBoostClient } from "@/types/vault";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

export default function BrandBoostPage() {
  const { data, loading, refreshData, notify } = useVault();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<BrandBoostClient | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<BrandBoostClient | null>(null);
  const [invoicePreviewClient, setInvoicePreviewClient] = useState<BrandBoostClient | null>(null);
  const [noteEdits, setNoteEdits] = useState<Record<string, string>>({});

  const defaultForm = {
    client_name: "",
    business_name: "",
    phone: "",
    email: "",
    lead_id: "",
    plans: [
      {
        plan_name: "Meta Ads (Facebook & Instagram)",
        description: "Meta Ads Setup, Audience Targeting & Weekly Performance Reporting",
        qty: 1,
        unit_price: 10000,
      },
      {
        plan_name: "BrandBoost Reels Pack",
        description: "Monthly 12 Vertical Reels + Graphic Creatives",
        qty: 1,
        unit_price: 15000,
      },
    ],
    meta_ad_spend: "20000",
    google_ad_spend: "10000",
    reels_committed: "12",
    reels_delivered: "0",
    roas: "3.5",
    status: "active" as BrandBoostClient["status"],
    campaign_notes: "",
  };

  const [form, setForm] = useState(defaultForm);

  const computedRetainer = form.plans.reduce(
    (sum, p) => sum + Number(p.qty || 1) * Number(p.unit_price || 0),
    0
  );

  function openNewModal() {
    setEditingClient(null);
    setForm(defaultForm);
    setModalOpen(true);
  }

  function openEditModal(c: BrandBoostClient) {
    setEditingClient(c);
    setForm({
      client_name: c.client_name,
      business_name: c.business_name,
      phone: c.phone || "",
      email: c.email || "",
      lead_id: c.lead_id || "",
      plans:
        c.plans && c.plans.length > 0
          ? c.plans.map((p) => ({
              plan_name: p.plan_name,
              description: p.description,
              qty: p.qty,
              unit_price: p.unit_price,
            }))
          : [
              {
                plan_name: "BrandBoost Monthly Retainer",
                description: `${c.reels_committed} Reels/mo + Ads Management`,
                qty: 1,
                unit_price: c.monthly_retainer,
              },
            ],
      meta_ad_spend: String(c.meta_ad_spend),
      google_ad_spend: String(c.google_ad_spend),
      reels_committed: String(c.reels_committed),
      reels_delivered: String(c.reels_delivered),
      roas: String(c.roas),
      status: c.status,
      campaign_notes: c.campaign_notes,
    });
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const endpoint = "/api/brandboost";
    const method = editingClient ? "PATCH" : "POST";
    const payload = {
      ...(editingClient ? { id: editingClient.id } : {}),
      client_name: form.client_name,
      business_name: form.business_name,
      phone: form.phone,
      email: form.email,
      lead_id: form.lead_id,
      plans: form.plans,
      monthly_retainer: computedRetainer,
      meta_ad_spend: Number(form.meta_ad_spend || 0),
      google_ad_spend: Number(form.google_ad_spend || 0),
      reels_committed: Number(form.reels_committed || 0),
      reels_delivered: Number(form.reels_delivered || 0),
      roas: Number(form.roas || 0),
      status: form.status,
      campaign_notes: form.campaign_notes,
    };

    const res = await fetch(endpoint, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Save Failed", json.error || "Check input fields", "error");
      return;
    }
    setModalOpen(false);
    notify(
      editingClient ? "BrandBoost Client Updated" : "BrandBoost Client Added",
      `${json.client.business_name} saved.`
    );
    await refreshData();
  }

  async function handleRecordPayment(payload: PaymentInputPayload) {
    if (!paymentTarget) return;
    const res = await fetch("/api/brandboost", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: paymentTarget.id, add_payment: payload }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Payment Failed", json.error || "Could not log payment.", "error");
      return;
    }
    setPaymentTarget(null);
    notify(
      "Payment Recorded",
      `${formatINR(payload.amount)} logged for ${paymentTarget.business_name}.`,
      "success",
      true
    );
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
    const rows = list.map((c) => {
      const paid = (c.payments || [])
        .filter((p) => p.status === "SUCCESS")
        .reduce((s, p) => s + Number(p.amount), 0);
      return [
        c.business_name,
        c.client_name,
        c.phone || "—",
        c.email || "—",
        c.monthly_retainer,
        paid,
        Math.max(0, c.monthly_retainer - paid),
        c.meta_ad_spend,
        c.google_ad_spend,
        `${c.roas}x`,
        c.reels_delivered,
        c.reels_committed,
        c.status.toUpperCase(),
        c.campaign_notes,
      ];
    });

    const sheet = {
      name: "BrandBoost Retainers",
      headers: [
        "Business",
        "Client",
        "Phone",
        "Email",
        "Retainer (INR)",
        "Paid (INR)",
        "Balance Due (INR)",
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
      subtitle="Multi-plan packages, UTR payments, 0% GST invoices, ROAS & monthly reel deliverables"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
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
                onClick={openNewModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
              >
                <Plus className="h-4 w-4" />
                Add BrandBoost Client
              </button>
            </div>
          </div>

          <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-5">
            {data.brandboost_clients.map((c) => {
              const reelPct =
                c.reels_committed > 0
                  ? Math.min(100, Math.round((c.reels_delivered / c.reels_committed) * 100))
                  : 100;
              const paid = (c.payments || [])
                .filter((p) => p.status === "SUCCESS")
                .reduce((s, p) => s + Number(p.amount), 0);
              const due = Math.max(0, c.monthly_retainer - paid);
              const payBadge =
                due <= 0 && c.monthly_retainer > 0
                  ? { label: "PAID", cls: "bg-emerald-100 text-emerald-800" }
                  : paid > 0
                    ? { label: "PARTIALLY PAID", cls: "bg-amber-100 text-amber-800" }
                    : { label: "UNPAID", cls: "bg-[#FFF1F3] text-[#8B1E3F]" };
              const clientInvoice = brandboostToInvoice(c, data.settings);

              return (
                <div key={c.id} className="glass-card rounded-2xl p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-extrabold text-[#1F171A]">{c.business_name}</h3>
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${payBadge.cls}`}>
                          {payBadge.label}
                        </span>
                      </div>
                      <p className="text-xs text-[#6B5A60] mt-0.5">
                        {c.client_name} {c.phone ? `• ${c.phone}` : ""}{" "}
                        {c.lead_id ? `• ${c.lead_id}` : ""}
                      </p>
                      <p className="text-xs text-[#6B5A60]">
                        Retainer:{" "}
                        <strong className="text-[#8B1E3F]">{formatINR(c.monthly_retainer)}/mo</strong>{" "}
                        • Paid: <strong className="text-emerald-700">{formatINR(paid)}</strong> • Due:{" "}
                        <strong className="text-[#8B1E3F]">{formatINR(due)}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => openEditModal(c)}
                        className="rounded-lg p-1.5 bg-[#FFF1F3] text-[#8B1E3F] hover:bg-[#FDE2E7]"
                        title="Edit Client & Plans"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-2.5 py-0.5 text-xs font-extrabold text-[#8B1E3F]">
                        <TrendingUp className="h-3.5 w-3.5" />
                        {c.roas}x ROAS
                      </span>
                    </div>
                  </div>

                  {/* Multi-Plan Pills */}
                  {c.plans && c.plans.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {c.plans.map((p, i) => (
                        <span
                          key={i}
                          className="rounded-lg bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-0.5 text-[10px] font-bold text-[#6E142C]"
                        >
                          {p.plan_name} ({formatINR(p.amount)})
                        </span>
                      ))}
                    </div>
                  )}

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
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          onClick={() => incrementReel(c)}
                          disabled={c.reels_delivered >= c.reels_committed}
                          className="rounded-lg bg-[#FFF1F3] hover:bg-[#FDE2E7] disabled:opacity-50 px-2.5 py-1 text-[11px] font-bold text-[#8B1E3F]"
                        >
                          +1 Reel
                        </button>
                        <button
                          onClick={() => setPaymentTarget(c)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-bold"
                        >
                          <IndianRupee className="h-3 w-3" />
                          + Record Payment
                        </button>
                        <button
                          onClick={() => setInvoicePreviewClient(c)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#FFF1F3] hover:bg-[#FDE2E7] px-2.5 py-1 text-[11px] font-bold text-[#6E142C]"
                        >
                          <Eye className="h-3 w-3" />
                          View Invoice
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => handleExport("xlsx", c)}
                          className="rounded-lg bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-1 text-[10px] font-bold text-[#6E142C]"
                        >
                          .xlsx
                        </button>
                        <button
                          onClick={() => handleExport("pdf", c)}
                          className="rounded-lg bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-1 text-[10px] font-bold text-[#6E142C]"
                        >
                          PDF
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 1-Tap Mail & WhatsApp */}
                  <div className="pt-2 border-t border-[#FFF1F3]">
                    <ClientCommunicationActions
                      invoice={clientInvoice}
                      settings={data.settings}
                      onDone={refreshData}
                      notify={notify}
                      compact
                    />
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

      {paymentTarget && (
        <RecordPaymentModal
          title={paymentTarget.business_name}
          suggestedAmount={Math.max(
            0,
            paymentTarget.monthly_retainer -
              (paymentTarget.payments || [])
                .filter((p) => p.status === "SUCCESS")
                .reduce((s, p) => s + Number(p.amount), 0)
          )}
          onClose={() => setPaymentTarget(null)}
          onSubmit={handleRecordPayment}
        />
      )}

      {invoicePreviewClient && data && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-[#1F171A]/45 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-4xl my-6 space-y-3">
            <div className="no-print flex items-center justify-between rounded-2xl bg-white p-3.5 shadow-lg border border-[#FDE2E7]">
              <ClientCommunicationActions
                invoice={brandboostToInvoice(invoicePreviewClient, data.settings)}
                settings={data.settings}
                onDone={refreshData}
                notify={notify}
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] text-white px-3.5 py-2 text-xs font-bold"
                >
                  <Printer className="h-4 w-4" />
                  Print / Save PDF
                </button>
                <button
                  onClick={() => setInvoicePreviewClient(null)}
                  className="rounded-xl p-2 bg-[#FFF1F3] text-[#6E142C]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <InvoiceDocument
              invoice={brandboostToInvoice(invoicePreviewClient, data.settings)}
              settings={data.settings}
            />
          </div>
        </div>
      )}

      {/* New / Edit BrandBoost Client Modal */}
      {modalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-2xl bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-4 my-8"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              {editingClient
                ? `Edit BrandBoost Client — ${editingClient.business_name}`
                : "New BrandBoost Client"}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Client Contact Name
                </label>
                <input
                  required
                  placeholder="e.g. Manoj Singh"
                  value={form.client_name}
                  onChange={(e) => setForm((f) => ({ ...f, client_name: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Brand / Business Name
                </label>
                <input
                  required
                  placeholder="e.g. IRG Group"
                  value={form.business_name}
                  onChange={(e) => setForm((f) => ({ ...f, business_name: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Phone / WhatsApp (+91...)
                </label>
                <input
                  placeholder="+91 9261222034"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Client Email
                </label>
                <input
                  type="email"
                  placeholder="client@gmail.com"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Lead ID (Optional)
                </label>
                <input
                  placeholder="TK-LD-2026-0014"
                  value={form.lead_id}
                  onChange={(e) => setForm((f) => ({ ...f, lead_id: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            {/* Multi-Plan / Combo Packages Builder */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#6E142C]">
                  Combo Plans &amp; Services (Total Monthly Value: {formatINR(computedRetainer)})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      plans: [...f.plans, { plan_name: "", description: "", qty: 1, unit_price: 0 }],
                    }))
                  }
                  className="text-xs font-bold text-[#8B1E3F]"
                >
                  + Add Plan
                </button>
              </div>
              {form.plans.map((p, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-[#FFF1F3]/60 border border-[#FDE2E7] p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-0.5">
                      Plan / Service Name
                    </label>
                    <input
                      required
                      placeholder="e.g. Meta Ads Setup"
                      value={p.plan_name}
                      onChange={(e) => {
                        const next = [...form.plans];
                        next[idx] = { ...next[idx], plan_name: e.target.value };
                        setForm((f) => ({ ...f, plans: next }));
                      }}
                      className="w-full rounded-lg border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-0.5">
                      Description
                    </label>
                    <input
                      placeholder="Deliverables"
                      value={p.description}
                      onChange={(e) => {
                        const next = [...form.plans];
                        next[idx] = { ...next[idx], description: e.target.value };
                        setForm((f) => ({ ...f, plans: next }));
                      }}
                      className="w-full rounded-lg border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-0.5">
                      Qty
                    </label>
                    <input
                      required
                      type="number"
                      min="1"
                      value={p.qty}
                      onChange={(e) => {
                        const next = [...form.plans];
                        next[idx] = { ...next[idx], qty: Number(e.target.value) };
                        setForm((f) => ({ ...f, plans: next }));
                      }}
                      className="w-full rounded-lg border border-[#FDE2E7] bg-white px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-0.5">
                      Unit Price (₹)
                    </label>
                    <input
                      required
                      type="number"
                      min="0"
                      value={p.unit_price}
                      onChange={(e) => {
                        const next = [...form.plans];
                        next[idx] = { ...next[idx], unit_price: Number(e.target.value) };
                        setForm((f) => ({ ...f, plans: next }));
                      }}
                      className="w-full rounded-lg border border-[#FDE2E7] bg-white px-2 py-1.5 text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    {form.plans.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            plans: f.plans.filter((_, i) => i !== idx),
                          }))
                        }
                        className="p-1.5 text-[#8B1E3F]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Meta Ad Spend (₹)
                </label>
                <input
                  type="number"
                  value={form.meta_ad_spend}
                  onChange={(e) => setForm((f) => ({ ...f, meta_ad_spend: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Google Spend (₹)
                </label>
                <input
                  type="number"
                  value={form.google_ad_spend}
                  onChange={(e) => setForm((f) => ({ ...f, google_ad_spend: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Target ROAS (x)
                </label>
                <input
                  required
                  type="number"
                  step="0.1"
                  value={form.roas}
                  onChange={(e) => setForm((f) => ({ ...f, roas: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Reels Committed
                </label>
                <input
                  type="number"
                  value={form.reels_committed}
                  onChange={(e) => setForm((f) => ({ ...f, reels_committed: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Reels Delivered
                </label>
                <input
                  type="number"
                  value={form.reels_delivered}
                  onChange={(e) => setForm((f) => ({ ...f, reels_delivered: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Campaign Notes
              </label>
              <textarea
                rows={2}
                placeholder="Targeting radius, creative hooks, lead CPL goals..."
                value={form.campaign_notes}
                onChange={(e) => setForm((f) => ({ ...f, campaign_notes: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
              />
            </div>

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
                className="rounded-xl bg-[#8B1E3F] text-white px-5 py-2 text-xs font-bold"
              >
                {editingClient ? "Save Changes" : "Save Retainer"}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
