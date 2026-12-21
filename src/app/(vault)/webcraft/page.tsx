"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  Eye,
  FileSpreadsheet,
  Globe,
  IndianRupee,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ClientCommunicationActions } from "@/components/ClientCommunicationActions";
import { ComboPlanRows } from "@/components/ComboPlanRows";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import { PaymentInputPayload, RecordPaymentModal } from "@/components/RecordPaymentModal";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook } from "@/lib/exportUtils";
import { computeAdvanceAmount, syncPaymentToCashbook, webcraftToInvoice } from "@/lib/messaging";
import { parseApiResponse } from "@/lib/safeFetch";
import { SERVICE_CATALOG } from "@/lib/serviceCatalog";
import { WebCraftClient } from "@/types/vault";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

function daysUntil(dateStr: string): number {
  const diff = new Date(dateStr).getTime() - Date.now();
  return Math.ceil(diff / 86400000);
}

export default function WebCraftPage() {
  const { data, loading, refreshData, notify } = useVault();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<WebCraftClient | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<WebCraftClient | null>(null);
  const [paymentModalTab, setPaymentModalTab] = useState<"record" | "advance_request">("record");
  const [paymentModalPreset, setPaymentModalPreset] = useState<"advance50" | "full">("full");
  const [invoicePreviewClient, setInvoicePreviewClient] = useState<WebCraftClient | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const defaultForm = {
    client_name: "",
    business_name: "",
    phone: "",
    email: "",
    lead_id: "",
    domain: "",
    tech_stack: "Next.js 15 + Tailwind + Supabase",
    plans: [
      {
        plan_name: SERVICE_CATALOG[6].plan_name,
        description: SERVICE_CATALOG[6].description,
        qty: 1,
        unit_price: SERVICE_CATALOG[6].default_unit_price,
      },
    ],
    paid_amount: "0",
    renewal_date: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    hosting_status: "healthy" as WebCraftClient["hosting_status"],
    status: "active" as WebCraftClient["status"],
  };

  const [form, setForm] = useState(defaultForm);

  const computedTotalDeal = form.plans.reduce(
    (sum, p) => sum + Number(p.qty || 1) * Number(p.unit_price || 0),
    0
  );

  function openNewModal() {
    setEditingClient(null);
    setForm(defaultForm);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(c: WebCraftClient) {
    setEditingClient(c);
    setFormError(null);
    setForm({
      client_name: c.client_name,
      business_name: c.business_name,
      phone: c.phone || "",
      email: c.email || "",
      lead_id: c.lead_id || "",
      domain: c.domain,
      tech_stack: c.tech_stack,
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
                plan_name: "WebCraft Package",
                description: c.tech_stack,
                qty: 1,
                unit_price: c.project_value,
              },
            ],
      paid_amount: String(c.paid_amount),
      renewal_date: c.renewal_date,
      hosting_status: c.hosting_status,
      status: c.status,
    });
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const endpoint = "/api/webcraft";
      const method = editingClient ? "PATCH" : "POST";
      const body = editingClient
        ? {
            id: editingClient.id,
            client_name: form.client_name,
            business_name: form.business_name,
            phone: form.phone,
            email: form.email,
            lead_id: form.lead_id,
            domain: form.domain,
            tech_stack: form.tech_stack,
            plans: form.plans,
            project_value: computedTotalDeal,
            renewal_date: form.renewal_date,
            hosting_status: form.hosting_status,
            status: form.status,
          }
        : {
            ...form,
            project_value: computedTotalDeal,
            paid_amount: Number(form.paid_amount || 0),
          };

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const parsed = await parseApiResponse<{ client?: WebCraftClient }>(res);
      if (!parsed.ok) {
        const msg = parsed.error || "Check input fields";
        setFormError(msg);
        notify("Save Failed", msg, "error");
        return;
      }
      setModalOpen(false);
      notify(
        editingClient ? "WebCraft Client Updated" : "WebCraft Client Added",
        `${parsed.data.client?.business_name || form.client_name} saved.`,
        "success"
      );
      await refreshData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error saving WebCraft client.";
      setFormError(msg);
      notify("Save Failed", msg, "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleRecordPayment(payload: PaymentInputPayload) {
    if (!paymentTarget) return;
    try {
      const res = await fetch("/api/webcraft", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: paymentTarget.id, add_payment: payload }),
      });
      const parsed = await parseApiResponse(res);
      if (!parsed.ok) {
        notify("Payment Failed", parsed.error || "Could not log payment.", "error");
        return;
      }

      let cashbookNote = "";
      if (payload.sync_cashbook !== false && payload.status === "SUCCESS") {
        const planSummary =
          paymentTarget.plans?.map((p) => p.plan_name).filter(Boolean).join(", ") ||
          paymentTarget.business_name;
        const cb = await syncPaymentToCashbook({
          amount: payload.amount,
          partyName: paymentTarget.client_name,
          vertical: "webcraft",
          method: payload.method,
          date: payload.date,
          notes: `${planSummary} | UTR: ${payload.utr_ref}`,
        });
        cashbookNote = cb.ok
          ? " + synced to Cashbook"
          : ` (Cashbook sync note: ${cb.error || "failed"})`;
      }

      setPaymentTarget(null);
      notify(
        "Payment Recorded",
        `${formatINR(payload.amount)} logged for ${paymentTarget.business_name}${cashbookNote}.`,
        "success",
        true
      );
      await refreshData();
    } catch (err) {
      notify(
        "Payment Failed",
        err instanceof Error ? err.message : "Network error recording payment.",
        "error"
      );
    }
  }

  async function handleUpdateHosting(id: string, hosting_status: WebCraftClient["hosting_status"]) {
    const res = await fetch("/api/webcraft", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, hosting_status }),
    });
    if (res.ok) {
      notify("Hosting Status Updated", hosting_status.replace("_", " ").toUpperCase());
      await refreshData();
    }
  }

  async function handleExport(format: "xlsx" | "pdf", single?: WebCraftClient) {
    if (!data) return;
    const list = single ? [single] : data.webcraft_clients;
    const rows = list.map((c) => [
      c.business_name,
      c.client_name,
      c.phone || "—",
      c.email || "—",
      c.domain,
      c.tech_stack,
      c.renewal_date,
      c.hosting_status.replace("_", " ").toUpperCase(),
      c.project_value,
      c.paid_amount,
      Math.max(0, c.project_value - c.paid_amount),
      c.status.toUpperCase(),
    ]);

    const sheet = {
      name: "WebCraft Clients",
      headers: [
        "Business",
        "Client",
        "Phone",
        "Email",
        "Domain",
        "Tech Stack",
        "Renewal Date",
        "Hosting",
        "Project Value (INR)",
        "Paid (INR)",
        "Pending Due (INR)",
        "Status",
      ],
      rows,
    };

    const scopeLabel = single ? single.business_name : "All WebCraft Clients";

    if (format === "xlsx") {
      await exportExcelWorkbook({
        filename: single ? `WebCraft-${single.domain}` : "WebCraft-All-Clients",
        reportTitle: `WebCraft Report — ${scopeLabel}`,
        settings: data.settings,
        sheets: [sheet],
        audit: { vertical: "WebCraft", scope: scopeLabel, rowCount: rows.length },
      });
      notify("Excel Exported", `${scopeLabel} (.xlsx) downloaded.`);
    } else {
      const totalDue = list.reduce(
        (s, c) => s + Math.max(0, c.project_value - c.paid_amount),
        0
      );
      await exportBrandedPdfReport({
        title: "WebCraft Clients & Hosting Report",
        subtitle: scopeLabel,
        settings: data.settings,
        summaryChips: [
          { label: "Projects", value: String(list.length) },
          { label: "Pending Dues", value: formatINR(totalDue) },
        ],
        sections: [sheet],
        audit: { vertical: "WebCraft", scope: scopeLabel, rowCount: rows.length },
      });
    }
    await refreshData();
  }

  return (
    <AppShell
      title="WebCraft Clients & Hosting"
      subtitle="Multi-plan packages, UTR payment tracking, 0% GST invoices & 1-tap Mail/WhatsApp outreach"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#6B5A60]">
              {data.webcraft_clients.length} Active WebCraft Projects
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
                Add WebCraft Client
              </button>
            </div>
          </div>

          <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-5">
            {data.webcraft_clients.map((c) => {
              const txPaid = (c.payments || [])
                .filter((p) => p.status === "SUCCESS")
                .reduce((s, p) => s + Number(p.amount), 0);
              const effectivePaid = (c.payments || []).length > 0 ? txPaid : c.paid_amount;
              const due = Math.max(0, c.project_value - effectivePaid);
              const pct =
                c.project_value > 0
                  ? Math.min(100, Math.round((effectivePaid / c.project_value) * 100))
                  : 100;
              const daysLeft = daysUntil(c.renewal_date);
              const payBadge =
                due <= 0 && c.project_value > 0
                  ? { label: "PAID", cls: "bg-emerald-100 text-emerald-800" }
                  : effectivePaid > 0
                    ? { label: "PARTIALLY PAID", cls: "bg-amber-100 text-amber-800" }
                    : { label: "UNPAID", cls: "bg-[#FFF1F3] text-[#8B1E3F]" };
              const clientInvoice = webcraftToInvoice(c, data.settings);

              return (
                <div
                  key={c.id}
                  className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-extrabold text-[#1F171A]">
                            {c.business_name}
                          </h3>
                          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${payBadge.cls}`}>
                            {payBadge.label}
                          </span>
                        </div>
                        <p className="text-xs text-[#6B5A60] mt-0.5">
                          {c.client_name} {c.phone ? `• ${c.phone}` : ""}{" "}
                          {c.lead_id ? `• ${c.lead_id}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => openEditModal(c)}
                          className="rounded-lg p-1.5 bg-[#FFF1F3] text-[#8B1E3F] hover:bg-[#FDE2E7]"
                          title="Edit Client & Plans"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <select
                          value={c.hosting_status}
                          onChange={(e) =>
                            handleUpdateHosting(
                              c.id,
                              e.target.value as WebCraftClient["hosting_status"]
                            )
                          }
                          className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase border ${
                            c.hosting_status === "healthy"
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : c.hosting_status === "expiring_soon"
                                ? "bg-amber-50 text-amber-800 border-amber-200"
                                : "bg-[#FFF1F3] text-[#8B1E3F] border-[#FDE2E7]"
                          }`}
                        >
                          <option value="healthy">Healthy</option>
                          <option value="expiring_soon">Expiring Soon</option>
                          <option value="overdue">Overdue</option>
                          <option value="suspended">Suspended</option>
                        </select>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <a
                        href={`https://${c.domain}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#8B1E3F] hover:underline"
                      >
                        <Globe className="h-3.5 w-3.5" />
                        {c.domain}
                      </a>
                      <span className="text-[11px] text-[#6B5A60]">{c.tech_stack}</span>
                    </div>

                    {/* Multi-Plan Pills */}
                    {c.plans && c.plans.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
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
                  </div>

                  {/* Payment Milestones */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#6B5A60]">
                        Paid: <strong className="text-emerald-700">{formatINR(effectivePaid)}</strong>{" "}
                        / {formatINR(c.project_value)}
                      </span>
                      <span className="font-extrabold text-[#8B1E3F]">
                        Due: {formatINR(due)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#FFF1F3] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#8B1E3F] to-[#6E142C]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#6B5A60]">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3 w-3 text-[#8B1E3F]" />
                        Renewal: {c.renewal_date}
                      </span>
                      <span className={daysLeft < 0 ? "font-bold text-[#8B1E3F]" : ""}>
                        {daysLeft < 0 ? `${Math.abs(daysLeft)}d overdue` : `${daysLeft}d left`}
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="space-y-2 pt-2 border-t border-[#FFF1F3]">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          onClick={() => {
                            setPaymentModalTab("record");
                            setPaymentModalPreset("full");
                            setPaymentTarget(c);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-bold"
                        >
                          <IndianRupee className="h-3 w-3" />
                          + Record Payment
                        </button>
                        {due > 0 && (
                          <button
                            onClick={() => {
                              setPaymentModalTab("advance_request");
                              setPaymentModalPreset("advance50");
                              setPaymentTarget(c);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 text-white px-2.5 py-1 text-[11px] font-bold shadow-sm"
                            title="Send 50% Advance Payment Request or record 50% advance"
                          >
                            <Sparkles className="h-3 w-3" />
                            50% Advance ({formatINR(computeAdvanceAmount(clientInvoice))})
                          </button>
                        )}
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

                    <ClientCommunicationActions
                      invoice={clientInvoice}
                      settings={data.settings}
                      onDone={refreshData}
                      notify={notify}
                      compact
                      showAdvanceActions
                      sourceType="client"
                      clientTable="webcraft_clients"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Record Payment / 50% Advance Request Modal */}
      {paymentTarget && data && (
        <RecordPaymentModal
          title={paymentTarget.business_name}
          suggestedAmount={Math.max(
            0,
            paymentTarget.project_value -
              ((paymentTarget.payments || []).length > 0
                ? (paymentTarget.payments || [])
                    .filter((p) => p.status === "SUCCESS")
                    .reduce((s, p) => s + Number(p.amount), 0)
                : paymentTarget.paid_amount)
          )}
          totalValue={paymentTarget.project_value}
          paidAmount={
            (paymentTarget.payments || []).length > 0
              ? (paymentTarget.payments || [])
                  .filter((p) => p.status === "SUCCESS")
                  .reduce((s, p) => s + Number(p.amount), 0)
              : paymentTarget.paid_amount
          }
          invoice={webcraftToInvoice(paymentTarget, data.settings)}
          settings={data.settings}
          notify={notify}
          onDone={refreshData}
          initialTab={paymentModalTab}
          defaultPreset={paymentModalPreset}
          onClose={() => setPaymentTarget(null)}
          onSubmit={handleRecordPayment}
        />
      )}

      {/* Branded Invoice Preview Modal */}
      {invoicePreviewClient && data && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-[#1F171A]/45 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-4xl my-6 space-y-3">
            <div className="no-print flex items-center justify-between rounded-2xl bg-white p-3.5 shadow-lg border border-[#FDE2E7]">
              <ClientCommunicationActions
                invoice={webcraftToInvoice(invoicePreviewClient, data.settings)}
                settings={data.settings}
                onDone={refreshData}
                notify={notify}
                showAdvanceActions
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
              invoice={webcraftToInvoice(invoicePreviewClient, data.settings)}
              settings={data.settings}
            />
          </div>
        </div>
      )}

      {/* New / Edit WebCraft Client Modal */}
      {modalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-2xl bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-4 my-8"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              {editingClient ? `Edit WebCraft Client — ${editingClient.business_name}` : "New WebCraft Client"}
            </h3>

            {formError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Client Full Name *
                </label>
                <input
                  required
                  placeholder="e.g. Rajeshwar Verma"
                  value={form.client_name}
                  onChange={(e) => setForm((f) => ({ ...f, client_name: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Business / Company Name (or NIL)
                </label>
                <input
                  placeholder="e.g. Lohagarh Diagnostic Centre or NIL"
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
                  placeholder="+91 9876543210"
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
                  placeholder="client@domain.com"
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Live Domain (Optional / NIL)
                </label>
                <input
                  placeholder="e.g. clientdomain.in or NIL"
                  value={form.domain}
                  onChange={(e) => setForm((f) => ({ ...f, domain: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Tech Stack
                </label>
                <input
                  required
                  value={form.tech_stack}
                  onChange={(e) => setForm((f) => ({ ...f, tech_stack: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Hosting Renewal Date
                </label>
                <input
                  required
                  type="date"
                  value={form.renewal_date}
                  onChange={(e) => setForm((f) => ({ ...f, renewal_date: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
            </div>

            {/* Multi-Plan / Combo Packages Builder */}
            <ComboPlanRows
              title="Combo Plans & Packages"
              defaultVertical="webcraft"
              plans={form.plans}
              onChange={(plans) => setForm((f) => ({ ...f, plans }))}
            />

            {!editingClient && (
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Initial Advance Paid (₹) — Optional
                </label>
                <input
                  type="number"
                  min="0"
                  value={form.paid_amount}
                  onChange={(e) => setForm((f) => ({ ...f, paid_amount: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] text-white px-5 py-2 text-xs font-bold disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? "Saving..." : editingClient ? "Save Changes" : "Save Client"}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
