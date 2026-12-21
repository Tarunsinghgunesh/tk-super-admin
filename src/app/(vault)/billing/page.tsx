"use client";

import React, { Suspense, useEffect, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Download,
  FileCheck2,
  FileSpreadsheet,
  IndianRupee,
  Loader2,
  Mail,
  Plus,
  Printer,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ClientCommunicationActions } from "@/components/ClientCommunicationActions";
import { ComboPlanRows } from "@/components/ComboPlanRows";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import { PaymentInputPayload, RecordPaymentModal } from "@/components/RecordPaymentModal";
import { SendPdfEmailModal } from "@/components/SendPdfEmailModal";
import { TeamAgreementsSection } from "@/components/TeamAgreementsSection";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook } from "@/lib/exportUtils";
import { formatIstRelativeAndExact } from "@/lib/istTime";
import { computeInvoiceTotals, syncPaymentToCashbook } from "@/lib/messaging";
import { parseApiResponse } from "@/lib/safeFetch";
import { SERVICE_CATALOG } from "@/lib/serviceCatalog";
import { Agreement, Invoice, VerticalType } from "@/types/vault";

const AGENCY_FIRST_SETTLEMENT_CLAUSE =
  "Agency-First Settlement & Payout Policy: All client fees and retainers must be paid exclusively to TK Web Solutions official accounts/UPI first. Team payouts/salaries are disbursed internally by TK Web Solutions strictly after payment clearance; no direct or off-ledger team payments are permitted.";

const AGREEMENT_VERTICAL_PRESETS: Record<
  VerticalType | "custom",
  { title: string; scope: string; terms: string; value: number }
> = {
  webcraft: {
    title: "WebCraft Website / App Development Agreement",
    scope:
      "Responsive Next.js / Full-Stack Architecture & UI Build\nOn-Page SEO, Contact Forms & Lead Notification Sync\nStaging Preview, Final Deployment & 30-Day Bug Support",
    terms:
      `Payment Milestones: 50% advance at project kickoff; 50% prior to final production handover/domain transfer. Revision Scope: Up to 2 structured design/copy revision cycles before final approval. Paid domain/hosting renewals remain billed to client.\n\n${AGENCY_FIRST_SETTLEMENT_CLAUSE}`,
    value: 14999,
  },
  brandboost: {
    title: "BrandBoost Reels, Content & Meta Ads Retainer Agreement",
    scope:
      "Monthly Commercial Reel Shooting & High-Retention Editing\nStatic Posts, Stories & Social Calendar Coordination\nMeta Ads Campaign Setup, Targeting & Monthly Reporting",
    terms:
      `Payment Milestones: 50% advance before shoot scheduling; 50% upon mid-month milestone or before final watermark-free reel handover. Paid Meta/Google ad spend and outstation travel outside Bharatpur are excluded and borne by client. TK Media is not liable for platform account restrictions.\n\n${AGENCY_FIRST_SETTLEMENT_CLAUSE}`,
    value: 15000,
  },
  tapserve: {
    title: "TapServe Hospitality QR / NFC & Operations Agreement",
    scope:
      "TapServe NFC/QR Table & Room Digital Menu Setup\nKitchen Display / Reception & Owner Admin Panels\nRepeat Guest CRM, Loyalty & Google Review Booster Setup",
    terms:
      `Payment Milestones: Setup fee payable 50% at onboarding and 50% upon live venue activation. Monthly/transaction platform fees reconcile weekly under TK Web Solutions SLA; overdue invoices beyond 7 days may pause ordering.\n\n${AGENCY_FIRST_SETTLEMENT_CLAUSE}`,
    value: 11999,
  },
  custom: {
    title: "Custom Digital & Retainer Service Agreement",
    scope:
      "Defined Custom Deliverables & Technical Implementation\nMilestone Testing & Staging Walkthrough\nHandover Documentation & Post-Launch Support",
    terms:
      `Payment Milestones: 50% advance prior to initiation, 50% prior to final completion and asset transfer. Any third-party API, domain, hardware, or ad spend charges are billed separately.\n\n${AGENCY_FIRST_SETTLEMENT_CLAUSE}`,
    value: 20000,
  },
};

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

function BillingStudioInner() {
  const searchParams = useSearchParams();
  const { data, session, permissions, loading, refreshData, notify } = useVault();
  const isSuperAdmin = session.role === "super_admin";

  const existingClientOptions = React.useMemo(() => {
    if (!data) return [];
    const list: Array<{
      key: string;
      label: string;
      vertical: VerticalType;
      client_name: string;
      business_name: string;
      email: string;
      phone: string;
      lead_id: string;
    }> = [];
    for (const c of data.webcraft_clients || []) {
      list.push({
        key: `wc-${c.id}`,
        label: `[WebCraft] ${c.business_name} — ${c.client_name}`,
        vertical: "webcraft",
        client_name: c.client_name,
        business_name: c.business_name,
        email: c.email || "",
        phone: c.phone || "",
        lead_id: c.lead_id || "",
      });
    }
    for (const c of data.brandboost_clients || []) {
      list.push({
        key: `bb-${c.id}`,
        label: `[BrandBoost] ${c.business_name} — ${c.client_name}`,
        vertical: "brandboost",
        client_name: c.client_name,
        business_name: c.business_name,
        email: c.email || "",
        phone: c.phone || "",
        lead_id: c.lead_id || "",
      });
    }
    for (const p of data.properties || []) {
      list.push({
        key: `ts-${p.id}`,
        label: `[TapServe] ${p.name} (${p.city})`,
        vertical: "tapserve",
        client_name: p.name,
        business_name: p.name,
        email: p.contact_email || "",
        phone: p.contact_phone || "",
        lead_id: "",
      });
    }
    return list;
  }, [data]);

  const [activeTab, setActiveTab] = useState<"invoices" | "agreements" | "team_agreements">(
    searchParams.get("tab") === "team_agreements" ? "team_agreements" : "invoices"
  );
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [selectedAgreement, setSelectedAgreement] = useState<Agreement | null>(null);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [agreementModalOpen, setAgreementModalOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [pdfEmailModal, setPdfEmailModal] = useState<
    | { docType: "invoice"; invoice: Invoice }
    | { docType: "client_agreement"; agreement: Agreement }
    | null
  >(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const [invSaving, setInvSaving] = useState(false);
  const [invError, setInvError] = useState<string | null>(null);
  const [agrSaving, setAgrSaving] = useState(false);
  const [agrError, setAgrError] = useState<string | null>(null);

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
        service: SERVICE_CATALOG[3].plan_name,
        description: SERVICE_CATALOG[3].description,
        qty: 1,
        rate: SERVICE_CATALOG[3].default_unit_price,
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
    templateKey: "tapserve" as VerticalType | "custom",
    client_name: "",
    business_name: "",
    client_email: "",
    client_phone: "",
    client_address: "",
    title: AGREEMENT_VERTICAL_PRESETS.tapserve.title,
    scope_text: AGREEMENT_VERTICAL_PRESETS.tapserve.scope,
    contract_value: AGREEMENT_VERTICAL_PRESETS.tapserve.value,
    gst_applicable: false,
    discount_amount: 0,
    effective_date: new Date().toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    status: "draft" as Agreement["status"],
    terms: AGREEMENT_VERTICAL_PRESETS.tapserve.terms,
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
    setInvError(null);
    setInvSaving(true);
    try {
      const res = await fetch("/api/billing/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(invForm),
      });
      const parsed = await parseApiResponse<{ invoice?: Invoice }>(res);
      if (!parsed.ok) {
        const msg = parsed.error || "Check invoice fields.";
        setInvError(msg);
        notify("Invoice Failed", msg, "error");
        return;
      }
      setInvoiceModalOpen(false);
      if (parsed.data.invoice) setSelectedInvoice(parsed.data.invoice);
      setActiveTab("invoices");
      notify(
        "Invoice Created",
        `${parsed.data.invoice?.invoice_number || "Invoice"} generated.`,
        "success",
        true
      );
      await refreshData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error generating invoice.";
      setInvError(msg);
      notify("Invoice Failed", msg, "error");
    } finally {
      setInvSaving(false);
    }
  }

  async function handleInvoiceStatusChange(id: string, payment_status: Invoice["payment_status"]) {
    const res = await fetch("/api/billing/invoices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, payment_status }),
    });
    const parsed = await parseApiResponse<{ invoice?: Invoice }>(res);
    if (parsed.ok && parsed.data.invoice) {
      setSelectedInvoice(parsed.data.invoice);
      notify(
        "Invoice Updated",
        `${parsed.data.invoice.invoice_number} marked ${payment_status.toUpperCase()}`
      );
      await refreshData();
    } else if (!parsed.ok) {
      notify("Update Failed", parsed.error || "Failed to update invoice.", "error");
    }
  }

  async function handleRecordInvoicePayment(payload: PaymentInputPayload) {
    if (!selectedInvoice) return;
    try {
      const res = await fetch("/api/billing/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selectedInvoice.id, add_payment: payload }),
      });
      const parsed = await parseApiResponse<{ invoice?: Invoice }>(res);
      if (!parsed.ok) {
        notify("Payment Failed", parsed.error || "Could not record transaction.", "error");
        return;
      }
      let cashbookNote = "";
      if (payload.sync_cashbook !== false && payload.status === "SUCCESS") {
        const cb = await syncPaymentToCashbook({
          amount: payload.amount,
          partyName: selectedInvoice.client_name,
          vertical: selectedInvoice.vertical,
          method: payload.method,
          date: payload.date,
          notes: `${selectedInvoice.invoice_number} (${selectedInvoice.business_name}) | UTR: ${payload.utr_ref}`,
        });
        cashbookNote = cb.ok ? " + synced to Cashbook" : "";
      }
      setPaymentModalOpen(false);
      if (parsed.data.invoice) setSelectedInvoice(parsed.data.invoice);
      notify(
        "Payment Recorded",
        `${formatINR(payload.amount)} logged (UTR: ${payload.utr_ref})${cashbookNote}.`,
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

  async function handleCreateAgreement(e: React.FormEvent) {
    e.preventDefault();
    setAgrError(null);
    const scope_items = agrForm.scope_text
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!agrForm.client_name.trim() || agrForm.client_name.trim().length < 2) {
      setAgrError("Client Full Name (at least 2 characters) is required.");
      return;
    }
    if (!agrForm.title.trim() || agrForm.title.trim().length < 3) {
      setAgrError("Agreement Title is required.");
      return;
    }
    if (scope_items.length === 0) {
      setAgrError("Add at least one deliverable line under Scope Deliverables.");
      return;
    }
    if (!Number.isFinite(Number(agrForm.contract_value)) || Number(agrForm.contract_value) < 0) {
      setAgrError("Contract Value must be ₹0 or greater.");
      return;
    }
    setAgrSaving(true);
    try {
      const res = await fetch("/api/billing/agreements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...agrForm,
          terms: agrForm.terms.includes("Agency-First Settlement")
            ? agrForm.terms
            : `${agrForm.terms.trim()}\n\n${AGENCY_FIRST_SETTLEMENT_CLAUSE}`,
          scope_items,
        }),
      });
      const parsed = await parseApiResponse<{ agreement?: Agreement }>(res);
      if (!parsed.ok) {
        const msg = parsed.error || "Check agreement fields.";
        setAgrError(msg);
        notify("Agreement Failed", msg, "error");
        return;
      }
      setAgreementModalOpen(false);
      if (parsed.data.agreement) setSelectedAgreement(parsed.data.agreement);
      setActiveTab("agreements");
      notify(
        "Agreement Created",
        `${parsed.data.agreement?.agreement_number || "Agreement"} saved.`,
        "success"
      );
      await refreshData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error saving agreement.";
      setAgrError(msg);
      notify("Agreement Failed", msg, "error");
    } finally {
      setAgrSaving(false);
    }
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

  async function handleDownloadDocumentPdf(
    type: "invoice" | "client_agreement",
    id: string,
    filename: string
  ) {
    setDownloadingPdfId(id);
    try {
      const res = await fetch(`/api/pdf?type=${type}&id=${encodeURIComponent(id)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        notify("PDF Download Failed", err.error || "Could not generate PDF.", "error");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify("PDF Downloaded", `${filename} saved.`);
    } finally {
      setDownloadingPdfId(null);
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
                Client Agreements ({data.agreements.length})
              </button>
              {isSuperAdmin && (
                <button
                  onClick={() => setActiveTab("team_agreements")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                    activeTab === "team_agreements"
                      ? "bg-[#8B1E3F] text-white shadow"
                      : "text-[#6E142C]"
                  }`}
                >
                  <Users className="h-4 w-4" />
                  Team Agreements ({(data.team_agreements || []).length})
                </button>
              )}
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
              {permissions.canCreateDocs && (
                <>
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
                </>
              )}
            </div>
          </div>

          {activeTab === "team_agreements" && isSuperAdmin ? (
            <TeamAgreementsSection mode="super_admin_billing" />
          ) : (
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
                        {inv.pdf_emailed_at && (
                          <p className="text-[10px] font-semibold text-emerald-700 mt-1">
                            PDF Emailed: {formatIstRelativeAndExact(inv.pdf_emailed_at)}
                          </p>
                        )}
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
                      {agr.pdf_emailed_at && (
                        <p className="text-[10px] font-semibold text-emerald-700 mt-1">
                          PDF Emailed: {formatIstRelativeAndExact(agr.pdf_emailed_at)}
                        </p>
                      )}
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
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPdfEmailModal({ docType: "invoice", invoice: selectedInvoice })
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#F3C6D0] hover:bg-[#FDE2E7] text-[#6E142C] px-3 py-2 text-xs font-bold"
                      >
                        <Mail className="h-3.5 w-3.5 text-[#8B1E3F]" />
                        Email PDF + Greeting
                      </button>
                      <button
                        type="button"
                        disabled={downloadingPdfId === selectedInvoice.id}
                        onClick={() =>
                          handleDownloadDocumentPdf(
                            "invoice",
                            selectedInvoice.id,
                            `${selectedInvoice.invoice_number}.pdf`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#F3C6D0] hover:bg-[#FDE2E7] text-[#6E142C] px-3 py-2 text-xs font-bold"
                      >
                        <Download className="h-3.5 w-3.5 text-[#8B1E3F]" />
                        Download PDF
                      </button>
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
                        Print
                      </button>
                    </div>
                  </div>

                  <InvoiceDocument invoice={selectedInvoice} settings={data.settings} />
                </>
              )}

              {activeTab === "agreements" && selectedAgreement && (
                <>
                  <div className="no-print flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPdfEmailModal({
                          docType: "client_agreement",
                          agreement: selectedAgreement,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Email PDF + Greeting
                    </button>
                    <button
                      type="button"
                      disabled={downloadingPdfId === selectedAgreement.id}
                      onClick={() =>
                        handleDownloadDocumentPdf(
                          "client_agreement",
                          selectedAgreement.id,
                          `${selectedAgreement.agreement_number}.pdf`
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#F3C6D0] hover:bg-[#FDE2E7] text-[#6E142C] px-4 py-2 text-xs font-bold"
                    >
                      <Download className="h-3.5 w-3.5 text-[#8B1E3F]" />
                      Download PDF
                    </button>
                    <button
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
                    >
                      <Printer className="h-4 w-4" />
                      Print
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
                        <div className="flex items-center gap-4">
                          <div>
                            <Image
                              src="/images/signature.webp"
                              alt="Tarun Singh Signature"
                              width={120}
                              height={42}
                              className="h-10 w-auto object-contain mb-1"
                            />
                            <p className="text-sm font-extrabold text-[#6E142C]">
                              {data.settings.founder_name}
                            </p>
                            <p className="text-[10px] font-bold uppercase text-[#6B5A60] border-t border-[#FDE2E7] pt-1">
                              For {data.settings.company_name} ({data.settings.gst_udyam_note})
                            </p>
                            {selectedAgreement.prepared_by && (
                              <p className="text-[10px] font-bold text-[#8B1E3F] mt-1">
                                Prepared By: {selectedAgreement.prepared_by}
                              </p>
                            )}
                          </div>
                          <svg width="68" height="68" viewBox="0 0 100 100" className="shrink-0">
                            <circle cx="50" cy="50" r="44" fill="#FFFFFF" stroke="#8B1E3F" strokeWidth="2.5" />
                            <circle cx="50" cy="50" r="38" fill="none" stroke="#8B1E3F" strokeWidth="1" strokeDasharray="3 2" />
                            <circle cx="50" cy="50" r="24" fill="#FFF1F3" stroke="#8B1E3F" strokeWidth="1.5" />
                            <text x="50" y="21" textAnchor="middle" fill="#8B1E3F" fontSize="6.5" fontWeight="800" letterSpacing="1">TK WEB SOLUTIONS</text>
                            <text x="50" y="51" textAnchor="middle" fill="#6E142C" fontSize="14" fontWeight="900">TK</text>
                            <text x="50" y="61" textAnchor="middle" fill="#8B1E3F" fontSize="6.5" fontWeight="800">VERIFIED</text>
                            <text x="50" y="84" textAnchor="middle" fill="#8B1E3F" fontSize="6" fontWeight="800" letterSpacing="0.8">BHARATPUR • RJ</text>
                          </svg>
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
          )}
        </div>
      )}

      {pdfEmailModal && pdfEmailModal.docType === "invoice" && (
        <SendPdfEmailModal
          docType="invoice"
          docId={pdfEmailModal.invoice.id}
          docNumber={pdfEmailModal.invoice.invoice_number}
          pdfFilename={`${pdfEmailModal.invoice.invoice_number}.pdf`}
          defaultToEmail={pdfEmailModal.invoice.client_email || ""}
          defaultGreeting={`Namaste ${pdfEmailModal.invoice.client_name} ji,`}
          defaultSubject={`Invoice ${pdfEmailModal.invoice.invoice_number} — ${pdfEmailModal.invoice.business_name} | TK Web Solutions`}
          defaultMessageBody={`Hope you are doing well!\n\nPlease find attached your official PDF invoice (${pdfEmailModal.invoice.invoice_number}) for ${pdfEmailModal.invoice.business_name}. Total amount: ${formatINR(pdfEmailModal.invoice.total_amount)} (Balance Due: ${formatINR(computeInvoiceTotals(pdfEmailModal.invoice).due)}).\n\nPayment can be made via UPI (${data?.settings.default_upi_vpa || "tarun.8240@ptyes"}).`}
          onClose={() => setPdfEmailModal(null)}
          onSuccess={async ({ to }) => {
            notify("Invoice PDF Emailed", `Attached PDF delivered to ${to}.`, "success", true);
            await refreshData();
          }}
        />
      )}

      {pdfEmailModal && pdfEmailModal.docType === "client_agreement" && (
        <SendPdfEmailModal
          docType="client_agreement"
          docId={pdfEmailModal.agreement.id}
          docNumber={pdfEmailModal.agreement.agreement_number}
          pdfFilename={`${pdfEmailModal.agreement.agreement_number}.pdf`}
          defaultToEmail={pdfEmailModal.agreement.client_email || ""}
          defaultGreeting={`Namaste ${pdfEmailModal.agreement.client_name} ji,`}
          defaultSubject={`Official Service Agreement ${pdfEmailModal.agreement.agreement_number} — ${pdfEmailModal.agreement.business_name} | TK Web Solutions`}
          defaultMessageBody={`Thank you for partnering with TK Web Solutions!\n\nPlease find attached your official Service Agreement (${pdfEmailModal.agreement.agreement_number}) for ${pdfEmailModal.agreement.business_name} effective ${pdfEmailModal.agreement.effective_date}.\n\nKindly review the deliverables, payment milestones, and Agency-First settlement terms attached in the PDF.`}
          onClose={() => setPdfEmailModal(null)}
          onSuccess={async ({ to }) => {
            notify("Agreement PDF Emailed", `Attached PDF delivered to ${to}.`, "success", true);
            await refreshData();
          }}
        />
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

            {invError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{invError}</span>
              </div>
            )}

            <div className="rounded-2xl bg-[#FFF8F9] border border-[#FDE2E7] p-3">
              <label className="block text-[10px] font-bold uppercase text-[#8B1E3F] mb-1">
                Load Existing Vault Client (or enter manually below)
              </label>
              <select
                defaultValue=""
                onChange={(e) => {
                  const chosen = existingClientOptions.find((o) => o.key === e.target.value);
                  if (!chosen) return;
                  setInvForm((f) => ({
                    ...f,
                    vertical: chosen.vertical,
                    client_name: chosen.client_name,
                    business_name: chosen.business_name,
                    client_email: chosen.email,
                    client_phone: chosen.phone,
                    lead_id: chosen.lead_id,
                  }));
                }}
                className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-semibold text-[#1F171A]"
              >
                <option value="">-- New Client (Manual Entry) --</option>
                {existingClientOptions.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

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
                  Business / Company Name (or NIL)
                </label>
                <input
                  placeholder="e.g. IRG Group or NIL"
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

            <ComboPlanRows
              title="Service Line Items / Combo Plans"
              defaultVertical={invForm.vertical}
              plans={invForm.items.map((item) => ({
                plan_name: item.service || "",
                description: item.description,
                qty: item.qty,
                unit_price: item.rate,
              }))}
              onChange={(rows) =>
                setInvForm((f) => ({
                  ...f,
                  items: rows.map((r) => ({
                    service: r.plan_name,
                    description: r.description,
                    qty: r.qty,
                    rate: r.unit_price,
                  })),
                }))
              }
            />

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
                disabled={invSaving}
                onClick={() => setInvoiceModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={invSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] text-white px-5 py-2 text-xs font-bold disabled:opacity-60"
              >
                {invSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {invSaving ? "Generating..." : "Generate Invoice"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Agreement Modal */}
      {agreementModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            noValidate
            onSubmit={handleCreateAgreement}
            className="w-full max-w-lg bg-white rounded-3xl p-5 sm:p-6 shadow-2xl border border-[#FDE2E7] space-y-3 my-8 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              Create Official Service Agreement
            </h3>
            {agrError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{agrError}</span>
              </div>
            )}
            <div className="rounded-2xl bg-[#FFF8F9] border border-[#FDE2E7] p-3">
              <label className="block text-[10px] font-bold uppercase text-[#8B1E3F] mb-1">
                Select Existing Vault Client (or Manual Entry)
              </label>
              <select
                defaultValue=""
                onChange={(e) => {
                  const chosen = existingClientOptions.find((o) => o.key === e.target.value);
                  if (!chosen) return;
                  setAgrForm((f) => ({
                    ...f,
                    vertical: chosen.vertical,
                    client_name: chosen.client_name,
                    business_name: chosen.business_name,
                    client_email: chosen.email,
                    client_phone: chosen.phone,
                  }));
                }}
                className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-semibold text-[#1F171A]"
              >
                <option value="">-- New Client (Manual Entry) --</option>
                {existingClientOptions.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Service Category Template
                </label>
                <select
                  value={agrForm.templateKey}
                  onChange={(e) => {
                    const key = e.target.value as VerticalType | "custom";
                    const preset = AGREEMENT_VERTICAL_PRESETS[key];
                    setAgrForm((f) => ({
                      ...f,
                      templateKey: key,
                      vertical: key === "custom" ? f.vertical : key,
                      title: preset.title,
                      scope_text: preset.scope,
                      terms: preset.terms,
                      contract_value: preset.value,
                    }));
                  }}
                  className="w-full min-h-[42px] rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm font-semibold"
                >
                  <option value="webcraft">WebCraft (Web / App)</option>
                  <option value="brandboost">BrandBoost (Reels / Meta Ads)</option>
                  <option value="tapserve">TapServe (Hospitality QR/NFC)</option>
                  <option value="custom">Custom Scope</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Contract Value (₹)
                </label>
                <input
                  type="number"
                  value={agrForm.contract_value}
                  onChange={(e) =>
                    setAgrForm((f) => ({ ...f, contract_value: Number(e.target.value) }))
                  }
                  className="w-full min-h-[42px] rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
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
                  Business Name (or NIL)
                </label>
                <input
                  placeholder="Business Name or NIL"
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
                disabled={agrSaving}
                onClick={() => setAgreementModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={agrSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
              >
                {agrSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {agrSaving ? "Saving..." : "Save Agreement"}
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
