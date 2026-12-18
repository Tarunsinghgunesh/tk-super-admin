"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  FileCheck2,
  FileSpreadsheet,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook } from "@/lib/exportUtils";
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

  const [invForm, setInvForm] = useState({
    vertical: "webcraft" as VerticalType,
    client_name: "",
    business_name: "",
    client_email: "",
    client_phone: "",
    client_address: "",
    items: [{ description: "WebCraft Development & Hosting", qty: 1, rate: 25000 }],
    discount_amount: 0,
    gst_rate: 18,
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
    scope_text: "TapServe QR Ordering Deployment\nWeekly Settlement Reconciliation\nDedicated Technical Support",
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
    if (client || business) {
      setInvForm((prev) => ({
        ...prev,
        vertical:
          v === "tapserve" || v === "webcraft" || v === "brandboost" ? v : prev.vertical,
        client_name: client || prev.client_name,
        business_name: business || prev.business_name,
        items: [
          {
            description:
              v === "brandboost"
                ? "BrandBoost Monthly Social Media & Performance Retainer"
                : v === "tapserve"
                  ? "TapServe Commission Settlement"
                  : "WebCraft Project Milestone / Renewal",
            qty: 1,
            rate: amount ? Number(amount) : 25000,
          },
        ],
      }));
      setInvoiceModalOpen(true);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!data) return;
    if (!selectedInvoice && data.invoices.length > 0) {
      setSelectedInvoice(data.invoices[0]);
    }
    if (!selectedAgreement && data.agreements.length > 0) {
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
      notify("Invoice Updated", `${json.invoice.invoice_number} marked ${payment_status.toUpperCase()}`);
      await refreshData();
    }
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
      notify("Agreement Updated", `${json.agreement.agreement_number} is now ${status.toUpperCase()}`);
      await refreshData();
    }
  }

  async function handleBillingSummaryExport(format: "xlsx" | "pdf") {
    if (!data) return;
    const invRows = data.invoices.map((i) => [
      i.invoice_number,
      i.vertical.toUpperCase(),
      i.business_name,
      i.client_name,
      i.subtotal,
      i.gst_amount,
      i.total_amount,
      i.payment_status.toUpperCase(),
      i.due_date,
    ]);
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
      subtitle="Generate TK Web Solutions branded Invoices & Service Agreements and export Print-Ready PDFs"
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
                  activeTab === "invoices"
                    ? "bg-[#8B1E3F] text-white shadow"
                    : "text-[#6E142C]"
                }`}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Invoices ({data.invoices.length})
              </button>
              <button
                onClick={() => setActiveTab("agreements")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                  activeTab === "agreements"
                    ? "bg-[#8B1E3F] text-white shadow"
                    : "text-[#6E142C]"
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
                    gst_rate: data.settings.default_gst_rate,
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
            <div className="no-print lg:col-span-5 space-y-3">
              {activeTab === "invoices"
                ? data.invoices.map((inv) => (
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
                          <option value="partial">Partial</option>
                          <option value="paid">Paid</option>
                          <option value="overdue">Overdue</option>
                        </select>
                      </div>
                      <p className="text-sm font-bold text-[#1F171A] mt-1">{inv.business_name}</p>
                      <div className="flex items-center justify-between text-xs text-[#6B5A60] mt-1">
                        <span className="uppercase font-semibold">{inv.vertical}</span>
                        <span className="font-extrabold text-[#1F171A]">
                          {formatINR(inv.total_amount)}
                        </span>
                      </div>
                    </div>
                  ))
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
            <div className="lg:col-span-7">
              <div className="no-print flex justify-end mb-3">
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
                >
                  <Printer className="h-4 w-4" />
                  Print / Download PDF
                </button>
              </div>

              {activeTab === "invoices" && selectedInvoice && (
                <div className="print-only-area bg-white rounded-3xl border-2 border-[#FDE2E7] shadow-xl overflow-hidden">
                  {/* Maroon + Pink Official Header */}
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
                        OFFICIAL TAX / SERVICE INVOICE
                      </span>
                      <p className="text-lg font-mono font-extrabold mt-2">
                        {selectedInvoice.invoice_number}
                      </p>
                      <p className="text-xs text-[#FDE2E7]">
                        Due Date: {selectedInvoice.due_date}
                      </p>
                    </div>
                  </div>

                  <div className="p-7 space-y-6">
                    {/* Bill To */}
                    <div className="rounded-2xl bg-[#FFF1F3] border border-[#FDE2E7] p-4 flex flex-wrap justify-between gap-4">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#8B1E3F]">
                          Billed To
                        </p>
                        <p className="text-sm font-extrabold text-[#1F171A] mt-0.5">
                          {selectedInvoice.business_name}
                        </p>
                        <p className="text-xs text-[#4A3B40]">{selectedInvoice.client_name}</p>
                        {selectedInvoice.client_address && (
                          <p className="text-xs text-[#6B5A60]">{selectedInvoice.client_address}</p>
                        )}
                      </div>
                      <div className="text-right text-xs text-[#4A3B40]">
                        <p className="uppercase font-bold text-[#8B1E3F]">
                          Vertical: {selectedInvoice.vertical}
                        </p>
                        <p className="mt-1">
                          Status:{" "}
                          <strong className="uppercase">{selectedInvoice.payment_status}</strong>
                        </p>
                        {selectedInvoice.client_phone && <p>{selectedInvoice.client_phone}</p>}
                      </div>
                    </div>

                    {/* Line Items */}
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b-2 border-[#8B1E3F] text-[#6E142C]">
                          <th className="py-2">Description</th>
                          <th className="py-2 text-right">Qty</th>
                          <th className="py-2 text-right">Rate</th>
                          <th className="py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#FFF1F3]">
                        {selectedInvoice.items.map((item, idx) => (
                          <tr key={idx}>
                            <td className="py-2.5 font-semibold text-[#1F171A]">
                              {item.description}
                            </td>
                            <td className="py-2.5 text-right">{item.qty}</td>
                            <td className="py-2.5 text-right">{formatINR(item.rate)}</td>
                            <td className="py-2.5 text-right font-bold">
                              {formatINR(item.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    {/* Totals */}
                    <div className="flex justify-end">
                      <div className="w-64 space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="text-[#6B5A60]">Subtotal</span>
                          <span className="font-semibold">{formatINR(selectedInvoice.subtotal)}</span>
                        </div>
                        {selectedInvoice.discount_amount > 0 && (
                          <div className="flex justify-between text-emerald-700">
                            <span>Discount</span>
                            <span>-{formatINR(selectedInvoice.discount_amount)}</span>
                          </div>
                        )}
                        {selectedInvoice.gst_rate > 0 && (
                          <div className="flex justify-between">
                            <span className="text-[#6B5A60]">
                              GST ({selectedInvoice.gst_rate}%)
                            </span>
                            <span>{formatINR(selectedInvoice.gst_amount)}</span>
                          </div>
                        )}
                        <div className="flex justify-between pt-2 border-t-2 border-[#8B1E3F] text-sm font-extrabold text-[#6E142C]">
                          <span>Total Payable</span>
                          <span>{formatINR(selectedInvoice.total_amount)}</span>
                        </div>
                      </div>
                    </div>

                    {selectedInvoice.notes && (
                      <div className="rounded-xl bg-[#FFF1F3]/60 p-3 text-xs text-[#4A3B40]">
                        <strong className="text-[#8B1E3F]">Payment Notes:</strong>{" "}
                        {selectedInvoice.notes}
                      </div>
                    )}

                    {/* Signature & Proprietorship Footer */}
                    <div className="pt-6 border-t border-[#FDE2E7] flex flex-wrap items-end justify-between gap-4">
                      <div className="text-[11px] text-[#6B5A60]">
                        <p className="font-bold text-[#6E142C]">
                          {data.settings.company_name} • {data.settings.gst_udyam_note}
                        </p>
                        <p>
                          {data.settings.company_address} • UPI: {data.settings.default_upi_vpa}
                        </p>
                        <p className="text-[10px] mt-0.5">{data.settings.document_footer_text}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-extrabold italic text-[#8B1E3F]">
                          {data.settings.founder_name}
                        </p>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B5A60] border-t border-[#FDE2E7] pt-1">
                          Authorized Signatory • Founder
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "agreements" && selectedAgreement && (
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
                        Between <strong>TK Web Solutions</strong> (Bharatpur, Rajasthan) and{" "}
                        <strong>{selectedAgreement.business_name}</strong> (Rep:{" "}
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
                        <p className="text-[#6B5A60]">Status & Validity</p>
                        <p className="text-sm font-bold uppercase">
                          {selectedAgreement.status} ({selectedAgreement.effective_date} →{" "}
                          {selectedAgreement.end_date || "Ongoing"})
                        </p>
                      </div>
                    </div>

                    <div>
                      <p className="font-bold uppercase text-[#8B1E3F] mb-1">Terms & Conditions</p>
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
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Invoice Modal */}
      {invoiceModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateInvoice}
            className="w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3 my-8"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              Create Official TK Web Solutions Invoice
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={invForm.vertical}
                onChange={(e) =>
                  setInvForm((f) => ({ ...f, vertical: e.target.value as VerticalType }))
                }
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              >
                <option value="webcraft">WebCraft</option>
                <option value="tapserve">TapServe</option>
                <option value="brandboost">BrandBoost</option>
              </select>
              <input
                required
                type="date"
                value={invForm.due_date}
                onChange={(e) => setInvForm((f) => ({ ...f, due_date: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="Client Name"
                value={invForm.client_name}
                onChange={(e) => setInvForm((f) => ({ ...f, client_name: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Business Name"
                value={invForm.business_name}
                onChange={(e) => setInvForm((f) => ({ ...f, business_name: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <input
              placeholder="Client Address (optional)"
              value={invForm.client_address}
              onChange={(e) => setInvForm((f) => ({ ...f, client_address: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#6E142C]">Line Items</span>
                <button
                  type="button"
                  onClick={() =>
                    setInvForm((f) => ({
                      ...f,
                      items: [...f.items, { description: "", qty: 1, rate: 0 }],
                    }))
                  }
                  className="text-xs font-bold text-[#8B1E3F]"
                >
                  + Add Line
                </button>
              </div>
              {invForm.items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    required
                    placeholder="Service description"
                    value={item.description}
                    onChange={(e) => {
                      const next = [...invForm.items];
                      next[idx] = { ...next[idx], description: e.target.value };
                      setInvForm((f) => ({ ...f, items: next }));
                    }}
                    className="col-span-6 rounded-lg border border-[#FDE2E7] px-2.5 py-1.5 text-xs"
                  />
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
                    className="col-span-2 rounded-lg border border-[#FDE2E7] px-2 py-1.5 text-xs"
                  />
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
                    className="col-span-3 rounded-lg border border-[#FDE2E7] px-2 py-1.5 text-xs"
                  />
                  {invForm.items.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setInvForm((f) => ({
                          ...f,
                          items: f.items.filter((_, i) => i !== idx),
                        }))
                      }
                      className="col-span-1 text-[#8B1E3F]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-[#6B5A60]">GST %</label>
                <select
                  value={invForm.gst_rate}
                  onChange={(e) => setInvForm((f) => ({ ...f, gst_rate: Number(e.target.value) }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                >
                  <option value={0}>0% (Non-GST)</option>
                  <option value={18}>18% GST</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#6B5A60]">Discount ₹</label>
                <input
                  type="number"
                  min="0"
                  value={invForm.discount_amount}
                  onChange={(e) =>
                    setInvForm((f) => ({ ...f, discount_amount: Number(e.target.value) }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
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
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold"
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
              <select
                value={agrForm.vertical}
                onChange={(e) =>
                  setAgrForm((f) => ({ ...f, vertical: e.target.value as VerticalType }))
                }
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              >
                <option value="tapserve">TapServe</option>
                <option value="webcraft">WebCraft</option>
                <option value="brandboost">BrandBoost</option>
              </select>
              <input
                required
                type="number"
                placeholder="Contract Value ₹"
                value={agrForm.contract_value}
                onChange={(e) =>
                  setAgrForm((f) => ({ ...f, contract_value: Number(e.target.value) }))
                }
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="Client Name"
                value={agrForm.client_name}
                onChange={(e) => setAgrForm((f) => ({ ...f, client_name: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Business Name"
                value={agrForm.business_name}
                onChange={(e) => setAgrForm((f) => ({ ...f, business_name: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <input
              required
              placeholder="Agreement Title"
              value={agrForm.title}
              onChange={(e) => setAgrForm((f) => ({ ...f, title: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <textarea
              rows={3}
              required
              placeholder="Scope items (one per line)"
              value={agrForm.scope_text}
              onChange={(e) => setAgrForm((f) => ({ ...f, scope_text: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
            />
            <textarea
              rows={3}
              placeholder="Terms & SLA"
              value={agrForm.terms}
              onChange={(e) => setAgrForm((f) => ({ ...f, terms: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
            />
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
