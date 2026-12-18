"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  FileCheck2,
  FileSpreadsheet,
  IndianRupee,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ClientCommunicationActions } from "@/components/ClientCommunicationActions";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import { PaymentInputPayload, RecordPaymentModal } from "@/components/RecordPaymentModal";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook } from "@/lib/exportUtils";
import { computeInvoiceTotals } from "@/lib/messaging";
import { Agreement, Invoice, VerticalType } from "@/types/vault";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

function BillingStudioInner() {
  const searchParams = useSearchParams();
  const { data, loading, refreshData, notify } = useVault();

  const [activeTab, setActiveTab] = useState<"invoices" | "agreements">("invoices");
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [selectedAgreement, setSelectedAgreement] = useState<Agreement | null>(null);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [agreementModalOpen, setAgreementModalOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);

  const [invForm, setInvForm] = useState({
    vertical: "webcraft" as VerticalType,
    client_name: "",
    business_name: "",
    client_email: "",
    client_phone: "",
    client_address: "",
    lead_id: "",
    invoice_date: new Date().toISOString().slice(0, 10),
    items: [
      {
        service: "Meta Ads (Facebook & Instagram)",
        description: "Setup, Management & Weekly Reporting",
        qty: 1,
        rate: 3500,
      },
    ],
    discount_amount: 0,
    gst_rate: 0,
    payment_status: "unpaid" as Invoice["payment_status"],
    due_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    notes: "Payable via UPI to tarun.8240@ptyes or bank transfer.",
  });

  const [agrForm, setAgrForm] = useState({
    vertical: "tapserve" as VerticalType,
    client_name: "",
    business_name: "",
    client_email: "",
    client_phone: "",
    client_address: "",
    title: "Service Level & SaaS Retainer Agreement",
    scope_text:
      "TapServe QR Ordering Deployment\nWeekly Settlement Reconciliation\nDedicated Technical Support",
    contract_value: 25000,
    gst_applicable: false,
    discount_amount: 0,
    effective_date: new Date().toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    status: "draft" as Agreement["status"],
    terms:
      "All deliverables remain under TK Web Solutions standard SLA. Overdue invoices beyond 7 days may pause active hosting or ordering services.",
  });

  useEffect(() => {
    const v = searchParams.get("vertical");
    const client = searchParams.get("client");
    const business = searchParams.get("business");
    const amount = searchParams.get("amount");
    const phone = searchParams.get("phone");
    const email = searchParams.get("email");
    const leadId = searchParams.get("leadId");
    if (client || business) {
      setInvForm((prev) => ({
        ...prev,
        vertical:
          v === "tapserve" || v === "webcraft" || v === "brandboost" ? v : prev.vertical,
        client_name: client || prev.client_name,
        business_name: business || prev.business_name,
        client_phone: phone || prev.client_phone,
        client_email: email || prev.client_email,
        lead_id: leadId || prev.lead_id,
        gst_rate: 0,
        items: [
          {
            service:
              v === "brandboost"
                ? "BrandBoost Growth Retainer"
                : v === "tapserve"
                  ? "TapServe Commission Settlement"
                  : "WebCraft Project Milestone",
            description:
              v === "brandboost"
                ? "Monthly Social Media & Performance Marketing"
                : v === "tapserve"
                  ? "TapServe Weekly Commission Settlement"
                  : "Website / Application Development & Hosting",
            qty: 1,
            rate: amount ? Number(amount) : 15000,
          },
        ],
      }));
      setInvoiceModalOpen(true);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!data) return;
    if (selectedInvoice) {
      const fresh = data.invoices.find((i) => i.id === selectedInvoice.id);
      if (fresh) setSelectedInvoice(fresh);
    } else if (data.invoices.length > 0) {
      setSelectedInvoice(data.invoices[0]);
    }

    if (selectedAgreement) {
      const freshAgr = data.agreements.find((a) => a.id === selectedAgreement.id);
      if (freshAgr) setSelectedAgreement(freshAgr);
    } else if (data.agreements.length > 0) {
      setSelectedAgreement(data.agreements[0]);
    }
  }, [data, selectedInvoice, selectedAgreement]);

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/billing/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(invForm),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Invoice Failed", json.error || "Check invoice fields.", "error");
      return;
    }
    setInvoiceModalOpen(false);
    setSelectedInvoice(json.invoice);
    setActiveTab("invoices");
    notify("Invoice Created", `${json.invoice.invoice_number} generated.`, "success", true);
    await refreshData();
  }

  async function handleInvoiceStatusChange(id: string, payment_status: Invoice["payment_status"]) {
    const res = await fetch("/api/billing/invoices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, payment_status }),
    });
    const json = await res.json();
    if (res.ok) {
      setSelectedInvoice(json.invoice);
      notify(
        "Invoice Updated",
        `${json.invoice.invoice_number} marked ${payment_status.toUpperCase()}`
      );
      await refreshData();
    }
  }

  async function handleRecordInvoicePayment(payload: PaymentInputPayload) {
    if (!selectedInvoice) return;
    const res = await fetch("/api/billing/invoices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: selectedInvoice.id, add_payment: payload }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Payment Failed", json.error || "Could not record transaction.", "error");
      return;
    }
    setPaymentModalOpen(false);
    setSelectedInvoice(json.invoice);
    notify(
      "Payment Recorded",
      `${formatINR(payload.amount)} logged (UTR: ${payload.utr_ref}).`,
      "success",
      true
    );
    await refreshData();
  }

  async function handleCreateAgreement(e: React.FormEvent) {
    e.preventDefault();
    const scope_items = agrForm.scope_text
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetch("/api/billing/agreements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...agrForm,
        scope_items,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Agreement Failed", json.error || "Check agreement fields.", "error");
      return;
    }
    setAgreementModalOpen(false);
    setSelectedAgreement(json.agreement);
    setActiveTab("agreements");
    notify("Agreement Created", `${json.agreement.agreement_number} saved.`);
    await refreshData();
  }

  async function handleAgreementStatusChange(id: string, status: Agreement["status"]) {
    const res = await fetch("/api/billing/agreements", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    const json = await res.json();
    if (res.ok) {
      setSelectedAgreement(json.agreement);
      notify(
        "Agreement Updated",
        `${json.agreement.agreement_number} is now ${status.toUpperCase()}`
      );
      await refreshData();
    }
  }

  async function handleBillingSummaryExport(format: "xlsx" | "pdf") {
    if (!data) return;
    const invRows = data.invoices.map((i) => {
      const { paid, due } = computeInvoiceTotals(i);
      return [
        i.invoice_number,
        i.vertical.toUpperCase(),
        i.business_name,
        i.client_name,
        i.subtotal,
        i.gst_amount,
        i.total_amount,
        paid,
        due,
        i.payment_status.toUpperCase(),
        i.due_date,
      ];
    });
    const agrRows = data.agreements.map((a) => [
      a.agreement_number,
      a.vertical.toUpperCase(),
      a.business_name,
      a.title,
      a.contract_value,
      a.status.toUpperCase(),
      a.effective_date,
    ]);

    const invSheet = {
      name: "Invoices Summary",
      headers: [
        "Invoice #",
        "Vertical",
        "Business",
        "Client",
        "Subtotal",
        "GST",
        "Total (INR)",
        "Paid (INR)",
        "Balance Due (INR)",
        "Status",
        "Due Date",
      ],
      rows: invRows,
    };
    const agrSheet = {
      name: "Agreements Summary",
      headers: [
        "Agreement #",
        "Vertical",
        "Business",
        "Title",
        "Contract Value",
        "Status",
        "Effective Date",
      ],
      rows: agrRows,
    };

    if (format === "xlsx") {
      await exportExcelWorkbook({
        filename: "TK-Billing-Agreements-Summary",
        reportTitle: "Invoices & Service Agreements Register",
        settings: data.settings,
        sheets: [invSheet, agrSheet],
        audit: {
          vertical: "Billing",
          scope: "All Invoices & Agreements",
          rowCount: invRows.length + agrRows.length,
        },
      });
      notify("Excel Exported", "Complete billing summary (.xlsx) downloaded.");
    } else {
      await exportBrandedPdfReport({
        title: "Billing & Agreements Summary",
        subtitle: `${data.invoices.length} Invoices • ${data.agreements.length} Agreements`,
        settings: data.settings,
        sections: [invSheet, agrSheet],
        audit: {
          vertical: "Billing",
          scope: "All Invoices & Agreements",
          rowCount: invRows.length + agrRows.length,
        },
      });
    }
    await refreshData();
  }

  return (
    <AppShell
      title="Official Billing & Agreements Studio"
      subtitle="Generate TK Web Solutions Invoices (0% GST default), log UTR payments, send via Resend/WhatsApp & print PDFs"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          {/* Tabs & Create Buttons */}
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-2xl bg-[#FFF1F3] border border-[#FDE2E7] p-1">
              <button
                onClick={() => setActiveTab("invoices")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                  activeTab === "invoices" ? "bg-[#8B1E3F] text-white shadow" : "text-[#6E142C]"
                }`}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Invoices ({data.invoices.length})
              </button>
              <button
                onClick={() => setActiveTab("agreements")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                  activeTab === "agreements" ? "bg-[#8B1E3F] text-white shadow" : "text-[#6E142C]"
                }`}
              >
                <FileCheck2 className="h-4 w-4" />
                Agreements ({data.agreements.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => handleBillingSummaryExport("xlsx")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] hover:bg-[#FDE2E7] px-3 py-2 text-xs font-bold text-[#6E142C]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#8B1E3F]" />
                Export Excel
              </button>
              <button
                onClick={() => handleBillingSummaryExport("pdf")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] hover:bg-[#FDE2E7] px-3 py-2 text-xs font-bold text-[#6E142C]"
              >
                <Printer className="h-3.5 w-3.5 text-[#8B1E3F]" />
                Export PDF
              </button>
              <button
                onClick={() => {
                  setInvForm((f) => ({
                    ...f,
                    gst_rate: data.settings.default_gst_rate ?? 0,
                    notes: `Payable via UPI to ${data.settings.default_upi_vpa} or bank transfer.`,
                  }));
                  setInvoiceModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
              >
                <Plus className="h-4 w-4" />
                New Invoice
              </button>
              <button
                onClick={() => setAgreementModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#8B1E3F] text-[#8B1E3F] hover:bg-[#FFF1F3] px-4 py-2 text-xs font-bold"
              >
                <Plus className="h-4 w-4" />
                New Agreement
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left List */}
            <div className="no-print lg:col-span-4 space-y-3">
              {activeTab === "invoices"
                ? data.invoices.map((inv) => {
                    const { paid, due } = computeInvoiceTotals(inv);
                    return (
                      <div
                        key={inv.id}
                        onClick={() => setSelectedInvoice(inv)}
                        className={`cursor-pointer rounded-2xl p-4 border transition-all ${
                          selectedInvoice?.id === inv.id
                            ? "bg-[#FFF1F3] border-[#8B1E3F] shadow-md"
                            : "glass-card hover:bg-[#FFF1F3]/50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-extrabold text-[#8B1E3F]">
                            {inv.invoice_number}
                          </span>
                          <select
                            value={inv.payment_status}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              handleInvoiceStatusChange(
                                inv.id,
                                e.target.value as Invoice["payment_status"]
                              )
                            }
                            className="rounded-full bg-white border border-[#FDE2E7] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#6E142C]"
                          >
                            <option value="unpaid">Unpaid</option>
                            <option value="partial">Partially Paid</option>
                            <option value="paid">Paid</option>
                            <option value="overdue">Overdue</option>
                          </select>
                        </div>
                        <p className="text-sm font-bold text-[#1F171A] mt-1">{inv.business_name}</p>
                        <p className="text-[11px] text-[#6B5A60]">{inv.client_name}</p>
                        <div className="flex items-center justify-between text-xs mt-2 pt-2 border-t border-[#FDE2E7]">
                          <span className="text-emerald-700 font-bold">
                            Paid: {formatINR(paid)}
                          </span>
                          <span className="font-extrabold text-[#8B1E3F]">
                            Due: {formatINR(due)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                : data.agreements.map((agr) => (
                    <div
                      key={agr.id}
                      onClick={() => setSelectedAgreement(agr)}
                      className={`cursor-pointer rounded-2xl p-4 border transition-all ${
                        selectedAgreement?.id === agr.id
                          ? "bg-[#FFF1F3] border-[#8B1E3F] shadow-md"
                          : "glass-card hover:bg-[#FFF1F3]/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-extrabold text-[#8B1E3F]">
                          {agr.agreement_number}
                        </span>
                        <select
                          value={agr.status}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            handleAgreementStatusChange(
                              agr.id,
                              e.target.value as Agreement["status"]
                            )
                          }
                          className="rounded-full bg-white border border-[#FDE2E7] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#6E142C]"
                        >
                          <option value="draft">Draft</option>
                          <option value="sent">Sent</option>
                          <option value="signed">Signed</option>
                          <option value="active">Active</option>
                          <option value="expired">Expired</option>
                        </select>
                      </div>
                      <p className="text-sm font-bold text-[#1F171A] mt-1">{agr.business_name}</p>
                      <p className="text-xs text-[#6B5A60] truncate">{agr.title}</p>
                    </div>
                  ))}
            </div>

            {/* Right Printable Official Preview */}
            <div className="lg:col-span-8 space-y-3">
              {activeTab === "invoices" && selectedInvoice && (
                <>
                  <div className="no-print glass-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
                    <ClientCommunicationActions
                      invoice={selectedInvoice}
                      settings={data.settings}
                      onDone={refreshData}
                      notify={notify}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setPaymentModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold shadow"
                      >
                        <IndianRupee className="h-3.5 w-3.5" />
                        + Record Payment
                      </button>
                      <button
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3.5 py-2 text-xs font-bold shadow"
                      >
                        <Printer className="h-4 w-4" />
                        Print / Save PDF
                      </button>
                    </div>
                  </div>

                  <InvoiceDocument invoice={selectedInvoice} settings={data.settings} />
                </>
              )}

              {activeTab === "agreements" && selectedAgreement && (
                <>
                  <div className="no-print flex justify-end">
                    <button
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
                    >
                      <Printer className="h-4 w-4" />
                      Print / Download PDF
                    </button>
                  </div>
                  <div className="print-only-area bg-white rounded-3xl border-2 border-[#FDE2E7] shadow-xl overflow-hidden">
                    <div className="bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white p-7 flex flex-wrap justify-between gap-4">
                      <div>
                        <p className="text-xl font-extrabold tracking-tight">
                          {data.settings.company_name}
                        </p>
                        <p className="text-xs text-[#FDE2E7] mt-1">
                          {data.settings.company_address}
                        </p>
                        <p className="text-xs text-[#FDE2E7]">
                          {data.settings.company_website} • {data.settings.company_phone} •{" "}
                          {data.settings.company_email}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase">
                          OFFICIAL SERVICE AGREEMENT
                        </span>
                        <p className="text-lg font-mono font-extrabold mt-2">
                          {selectedAgreement.agreement_number}
                        </p>
                        <p className="text-xs text-[#FDE2E7]">
                          Effective: {selectedAgreement.effective_date}
                        </p>
                      </div>
                    </div>

                    <div className="p-7 space-y-5 text-xs text-[#1F171A]">
                      <div className="rounded-2xl bg-[#FFF1F3] border border-[#FDE2E7] p-4">
                        <p className="text-base font-extrabold text-[#6E142C]">
                          {selectedAgreement.title}
                        </p>
                        <p className="mt-1">
                          Between <strong>{data.settings.company_name}</strong> (Bharatpur, Rajasthan)
                          and <strong>{selectedAgreement.business_name}</strong> (Rep:{" "}
                          {selectedAgreement.client_name}).
                        </p>
                      </div>

                      <div>
                        <p className="font-bold uppercase text-[#8B1E3F] mb-2">
                          Scope of Deliverables
                        </p>
                        <ul className="list-disc pl-5 space-y-1">
                          {selectedAgreement.scope_items.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="grid grid-cols-2 gap-4 rounded-xl border border-[#FDE2E7] p-3.5">
                        <div>
                          <p className="text-[#6B5A60]">Contract Value</p>
                          <p className="text-sm font-extrabold text-[#6E142C]">
                            {selectedAgreement.contract_value > 0
                              ? formatINR(selectedAgreement.contract_value)
                              : "Commission-Based SaaS"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[#6B5A60]">Status &amp; Validity</p>
                          <p className="text-sm font-bold uppercase">
                            {selectedAgreement.status} ({selectedAgreement.effective_date} →{" "}
                            {selectedAgreement.end_date || "Ongoing"})
                          </p>
                        </div>
                      </div>

                      <div>
                        <p className="font-bold uppercase text-[#8B1E3F] mb-1">
                          Terms &amp; Conditions
                        </p>
                        <p className="leading-relaxed text-[#4A3B40] whitespace-pre-wrap">
                          {selectedAgreement.terms}
                        </p>
                      </div>

                      <div className="pt-8 border-t border-[#FDE2E7] flex flex-wrap items-end justify-between gap-4">
                        <div>
                          <p className="text-sm font-extrabold italic text-[#8B1E3F]">
                            {data.settings.founder_name}
                          </p>
                          <p className="text-[10px] font-bold uppercase text-[#6B5A60] border-t border-[#FDE2E7] pt-1">
                            For {data.settings.company_name} ({data.settings.gst_udyam_note})
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold text-[#1F171A]">
                            {selectedAgreement.client_name}
                          </p>
                          <p className="text-[10px] font-bold uppercase text-[#6B5A60] border-t border-[#FDE2E7] pt-1">
                            Client Authorized Signature
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {paymentModalOpen && selectedInvoice && (
        <RecordPaymentModal
          title={selectedInvoice.invoice_number}
          suggestedAmount={computeInvoiceTotals(selectedInvoice).due}
          onClose={() => setPaymentModalOpen(false)}
          onSubmit={handleRecordInvoicePayment}
        />
      )}

      {/* Create Invoice Modal */}
      {invoiceModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateInvoice}
            className="w-full max-w-2xl bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-4 my-8"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              Create Official TK Web Solutions Invoice
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Vertical
                </label>
                <select
                  value={invForm.vertical}
                  onChange={(e) =>
                    setInvForm((f) => ({ ...f, vertical: e.target.value as VerticalType }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="webcraft">WebCraft</option>
                  <option value="tapserve">TapServe</option>
                  <option value="brandboost">BrandBoost</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Invoice Date
                </label>
                <input
                  required
                  type="date"
                  value={invForm.invoice_date}
                  onChange={(e) => setInvForm((f) => ({ ...f, invoice_date: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Due Date
                </label>
                <input
                  required
                  type="date"
                  value={invForm.due_date}
                  onChange={(e) => setInvForm((f) => ({ ...f, due_date: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Client Full Name
                </label>
                <input
                  required
                  placeholder="e.g. Manoj Singh"
                  value={invForm.client_name}
                  onChange={(e) => setInvForm((f) => ({ ...f, client_name: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Business / Company Name
                </label>
                <input
                  required
                  placeholder="e.g. IRG Group"
                  value={invForm.business_name}
                  onChange={(e) => setInvForm((f) => ({ ...f, business_name: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Phone / WhatsApp
                </label>
                <input
                  placeholder="+91 9261222034"
                  value={invForm.client_phone}
                  onChange={(e) => setInvForm((f) => ({ ...f, client_phone: e.target.value }))}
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
                  value={invForm.client_email}
                  onChange={(e) => setInvForm((f) => ({ ...f, client_email: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Lead ID (Optional)
                </label>
                <input
                  placeholder="TK-LD-2026-0014"
                  value={invForm.lead_id}
                  onChange={(e) => setInvForm((f) => ({ ...f, lead_id: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#6E142C]">
                  Service Line Items / Combo Plans
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setInvForm((f) => ({
                      ...f,
                      items: [...f.items, { service: "", description: "", qty: 1, rate: 0 }],
                    }))
                  }
                  className="text-xs font-bold text-[#8B1E3F]"
                >
                  + Add Service Plan
                </button>
              </div>
              {invForm.items.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-[#FFF1F3]/60 border border-[#FDE2E7] p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-0.5">
                      Service Name
                    </label>
                    <input
                      required
                      placeholder="e.g. Meta Ads"
                      value={item.service}
                      onChange={(e) => {
                        const next = [...invForm.items];
                        next[idx] = { ...next[idx], service: e.target.value };
                        setInvForm((f) => ({ ...f, items: next }));
                      }}
                      className="w-full rounded-lg border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-bold uppercase text-[#6B5A60] mb-0.5">
                      Deliverables / Description
                    </label>
                    <input
                      required
                      placeholder="Deliverables"
                      value={item.description}
                      onChange={(e) => {
                        const next = [...invForm.items];
                        next[idx] = { ...next[idx], description: e.target.value };
                        setInvForm((f) => ({ ...f, items: next }));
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
                      value={item.qty}
                      onChange={(e) => {
                        const next = [...invForm.items];
                        next[idx] = { ...next[idx], qty: Number(e.target.value) };
                        setInvForm((f) => ({ ...f, items: next }));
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
                      value={item.rate}
                      onChange={(e) => {
                        const next = [...invForm.items];
                        next[idx] = { ...next[idx], rate: Number(e.target.value) };
                        setInvForm((f) => ({ ...f, items: next }));
                      }}
                      className="w-full rounded-lg border border-[#FDE2E7] bg-white px-2 py-1.5 text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    {invForm.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setInvForm((f) => ({
                            ...f,
                            items: f.items.filter((_, i) => i !== idx),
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  GST Treatment
                </label>
                <select
                  value={invForm.gst_rate}
                  onChange={(e) => setInvForm((f) => ({ ...f, gst_rate: Number(e.target.value) }))}
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value={0}>0% (Exempt / Non-GST)</option>
                  <option value={5}>5% GST</option>
                  <option value={12}>12% GST</option>
                  <option value={18}>18% GST</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Discount Amount (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  value={invForm.discount_amount}
                  onChange={(e) =>
                    setInvForm((f) => ({ ...f, discount_amount: Number(e.target.value) }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Payment Status
                </label>
                <select
                  value={invForm.payment_status}
                  onChange={(e) =>
                    setInvForm((f) => ({
                      ...f,
                      payment_status: e.target.value as Invoice["payment_status"],
                    }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="unpaid">Unpaid</option>
                  <option value="partial">Partially Paid</option>
                  <option value="paid">Paid</option>
                  <option value="overdue">Overdue</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Invoice Notes / Payment Instructions
              </label>
              <input
                value={invForm.notes}
                onChange={(e) => setInvForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInvoiceModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#8B1E3F] text-white px-5 py-2 text-xs font-bold"
              >
                Generate Invoice
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Agreement Modal */}
      {agreementModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateAgreement}
            className="w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3 my-8"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              Create Official Service Agreement
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Vertical
                </label>
                <select
                  value={agrForm.vertical}
                  onChange={(e) =>
                    setAgrForm((f) => ({ ...f, vertical: e.target.value as VerticalType }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm"
                >
                  <option value="tapserve">TapServe</option>
                  <option value="webcraft">WebCraft</option>
                  <option value="brandboost">BrandBoost</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Contract Value (₹)
                </label>
                <input
                  required
                  type="number"
                  value={agrForm.contract_value}
                  onChange={(e) =>
                    setAgrForm((f) => ({ ...f, contract_value: Number(e.target.value) }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Client Full Name
                </label>
                <input
                  required
                  placeholder="Client Name"
                  value={agrForm.client_name}
                  onChange={(e) => setAgrForm((f) => ({ ...f, client_name: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Business Name
                </label>
                <input
                  required
                  placeholder="Business Name"
                  value={agrForm.business_name}
                  onChange={(e) => setAgrForm((f) => ({ ...f, business_name: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Agreement Title
              </label>
              <input
                required
                placeholder="Agreement Title"
                value={agrForm.title}
                onChange={(e) => setAgrForm((f) => ({ ...f, title: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Scope Deliverables (One per line)
              </label>
              <textarea
                rows={3}
                required
                value={agrForm.scope_text}
                onChange={(e) => setAgrForm((f) => ({ ...f, scope_text: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Terms &amp; SLA
              </label>
              <textarea
                rows={3}
                value={agrForm.terms}
                onChange={(e) => setAgrForm((f) => ({ ...f, terms: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAgreementModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold"
              >
                Save Agreement
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}

export default function BillingPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-[#6B5A60]">Loading Billing Studio...</div>}>
      <BillingStudioInner />
    </Suspense>
  );
}
