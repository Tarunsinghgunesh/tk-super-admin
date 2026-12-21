"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Eye,
  FileSpreadsheet,
  Film,
  IndianRupee,
  Loader2,
  Megaphone,
  Pencil,
  Plus,
  Printer,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ClientCommunicationActions } from "@/components/ClientCommunicationActions";
import { ComboPlanRows } from "@/components/ComboPlanRows";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import { PaymentInputPayload, RecordPaymentModal } from "@/components/RecordPaymentModal";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook, logPngExportAudit } from "@/lib/exportUtils";
import { brandboostToInvoice, computeAdvanceAmount, syncPaymentToCashbook } from "@/lib/messaging";
import { parseApiResponse } from "@/lib/safeFetch";
import { BRANDBOOST_CATALOG_TERMS, SERVICE_CATALOG } from "@/lib/serviceCatalog";
import { BrandBoostClient } from "@/types/vault";
import { Check, Copy, Download, Share2 } from "lucide-react";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

export default function BrandBoostPage() {
  const { data, permissions, loading, refreshData, notify } = useVault();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const internalBrandBoostPackages = SERVICE_CATALOG.filter((s) => s.vertical === "brandboost");

  function copyPackageForClient(pkg: (typeof internalBrandBoostPackages)[number]) {
    const text = `TK Web Solutions — ${pkg.plan_name}\nPrice: ₹${pkg.default_unit_price.toLocaleString("en-IN")}\nScope: ${pkg.description}\n\nNote: Ad budget billed directly to client Meta/Google account. 50% advance to start.`;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(pkg.id);
      notify("Package Copied", `${pkg.plan_name} ready to send.`);
      setTimeout(() => setCopiedId(null), 1800);
    });
  }

  async function downloadCataloguePdf() {
    if (!data) return;
    await exportBrandedPdfReport({
      title: `BrandBoost Media & Marketing Catalogue (${internalBrandBoostPackages.length} Packages)`,
      subtitle: "Client-Shareable Rate Card & Terms — TK Web Solutions",
      settings: data.settings,
      summaryChips: [
        { label: "Total Packages", value: String(internalBrandBoostPackages.length) },
        { label: "Advance", value: "50% Booking" },
        { label: "Turnaround", value: "24–48 hrs / edit" },
      ],
      sections: [
        {
          name: "BrandBoost Reels, Events & Social Media Rate Card",
          headers: ["Category", "Package Name", "Price (INR)", "Deliverables & Scope"],
          rows: internalBrandBoostPackages.map((p) => [
            p.categoryGroup || "BrandBoost",
            p.plan_name,
            `₹${p.default_unit_price.toLocaleString("en-IN")}`,
            `${p.description}${p.coverageNote ? ` (${p.coverageNote})` : ""}`,
          ]),
        },
        {
          name: "Standard Display Terms",
          headers: ["#", "Policy & Conditions"],
          rows: BRANDBOOST_CATALOG_TERMS.map((t, i) => [i + 1, t]),
        },
      ],
      audit: {
        vertical: "BrandBoost",
        scope: `BrandBoost Client Catalogue PDF (${internalBrandBoostPackages.length} Packages)`,
        rowCount: internalBrandBoostPackages.length,
      },
    });
    notify("Catalogue PDF Ready", "Client-safe BrandBoost PDF opened for Save/Print.");
  }

  async function downloadCataloguePng() {
    if (typeof window === "undefined" || !data) return;
    const width = 1240;
    const rowHeight = 68;
    const headerHeight = 190;
    const footerHeight = 195;
    const height = headerHeight + internalBrandBoostPackages.length * rowHeight + footerHeight;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // White + Light Pink background
    ctx.fillStyle = "#FFF8FA";
    ctx.fillRect(0, 0, width, height);

    // Header gradient band
    const grad = ctx.createLinearGradient(0, 0, width, headerHeight);
    grad.addColorStop(0, "#8B1E3F");
    grad.addColorStop(0.55, "#BE185D");
    grad.addColorStop(1, "#6E142C");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, 162);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "900 38px Inter, Arial, sans-serif";
    ctx.fillText("TK WEB SOLUTIONS — BRANDBOOST CATALOGUE", 56, 72);
    ctx.fillStyle = "#FDE2E7";
    ctx.font = "600 20px Inter, Arial, sans-serif";
    ctx.fillText(
      `Scrolls to Sales, Attention to Growth • ${internalBrandBoostPackages.length} Packages • Client Rate Card`,
      56,
      110
    );
    ctx.font = "600 16px Inter, Arial, sans-serif";
    ctx.fillText(
      `${data.settings.company_website}  |  ${data.settings.company_phone}  |  @tkmedia_official_`,
      56,
      140
    );

    // Package Rows (strictly client-safe pricing & deliverables, zero splits)
    let y = headerHeight;
    internalBrandBoostPackages.forEach((pkg, idx) => {
      ctx.fillStyle = idx % 2 === 0 ? "#FFFFFF" : "#FFF1F4";
      ctx.fillRect(42, y, width - 84, rowHeight - 8);
      ctx.strokeStyle = "#FBCFE8";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(42, y, width - 84, rowHeight - 8);

      ctx.fillStyle = "#6E142C";
      ctx.font = "800 19px Inter, Arial, sans-serif";
      ctx.fillText(`${pkg.categoryGroup || "BrandBoost"}: ${pkg.plan_name}`.slice(0, 62), 62, y + 25);

      ctx.fillStyle = "#5E4A51";
      ctx.font = "500 15px Inter, Arial, sans-serif";
      ctx.fillText(pkg.description.slice(0, 92), 62, y + 48);

      ctx.fillStyle = "#D90429";
      ctx.font = "900 24px Inter, Arial, sans-serif";
      const priceText = `₹${pkg.default_unit_price.toLocaleString("en-IN")}`;
      const m = ctx.measureText(priceText);
      ctx.fillText(priceText, width - 68 - m.width, y + 38);

      y += rowHeight;
    });

    // Terms & Footer Band
    ctx.fillStyle = "#FFF1F3";
    ctx.fillRect(42, y + 10, width - 84, 130);
    ctx.strokeStyle = "#F3C6D0";
    ctx.strokeRect(42, y + 10, width - 84, 130);

    ctx.fillStyle = "#6E142C";
    ctx.font = "800 16px Inter, Arial, sans-serif";
    ctx.fillText("STANDARD CLIENT TERMS:", 62, y + 38);
    ctx.fillStyle = "#4A3B40";
    ctx.font = "500 14px Inter, Arial, sans-serif";
    BRANDBOOST_CATALOG_TERMS.slice(0, 4).forEach((term, i) => {
      ctx.fillText(`• ${term.slice(0, 125)}`, 62, y + 64 + i * 20);
    });

    ctx.fillStyle = "#8B1E3F";
    ctx.fillRect(0, height - 38, width, 38);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 15px Inter, Arial, sans-serif";
    ctx.fillText(
      "From Dreams to Digital Reality • Bharatpur, Rajasthan • hello@tkwebsolutions.in",
      56,
      height - 14
    );

    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "TK-BrandBoost-Catalogue-2026.png";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      await logPngExportAudit({
        vertical: "BrandBoost",
        scope: `BrandBoost Shareable PNG (${internalBrandBoostPackages.length} Packages)`,
        rowCount: internalBrandBoostPackages.length,
      });
      notify("PNG Downloaded", "Shareable BrandBoost Catalogue PNG saved cleanly.");
    }, "image/png");
  }

  function shareAllBrandBoostWhatsapp() {
    const lines = [
      "*TK Web Solutions — BrandBoost & Media Rate Card*",
      "",
      ...internalBrandBoostPackages.map(
        (p) => `• *${p.plan_name}* — ₹${p.default_unit_price.toLocaleString("en-IN")} (${p.description})`
      ),
      "",
      `*Terms:* ${BRANDBOOST_CATALOG_TERMS.slice(0, 3).join(" | ")}`,
    ];
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`, "_blank", "noopener,noreferrer");
  }
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<BrandBoostClient | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<BrandBoostClient | null>(null);
  const [paymentModalTab, setPaymentModalTab] = useState<"record" | "advance_request">("record");
  const [paymentModalPreset, setPaymentModalPreset] = useState<"advance50" | "full">("full");
  const [invoicePreviewClient, setInvoicePreviewClient] = useState<BrandBoostClient | null>(null);
  const [noteEdits, setNoteEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const defaultForm = {
    client_name: "",
    business_name: "",
    phone: "",
    email: "",
    lead_id: "",
    plans: [
      {
        plan_name: SERVICE_CATALOG[3].plan_name,
        description: SERVICE_CATALOG[3].description,
        qty: 1,
        unit_price: SERVICE_CATALOG[3].default_unit_price,
      },
      {
        plan_name: SERVICE_CATALOG[1].plan_name,
        description: SERVICE_CATALOG[1].description,
        qty: 1,
        unit_price: SERVICE_CATALOG[1].default_unit_price,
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
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(c: BrandBoostClient) {
    setEditingClient(c);
    setFormError(null);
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
    setFormError(null);
    setSaving(true);
    try {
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
      const parsed = await parseApiResponse<{ client?: BrandBoostClient }>(res);
      if (!parsed.ok) {
        const msg = parsed.error || "Check input fields";
        setFormError(msg);
        notify("Save Failed", msg, "error");
        return;
      }
      setModalOpen(false);
      notify(
        editingClient ? "BrandBoost Client Updated" : "BrandBoost Client Added",
        `${parsed.data.client?.business_name || form.client_name} saved.`,
        "success"
      );
      await refreshData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error saving BrandBoost client.";
      setFormError(msg);
      notify("Save Failed", msg, "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleRecordPayment(payload: PaymentInputPayload) {
    if (!paymentTarget) return;
    try {
      const res = await fetch("/api/brandboost", {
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
          vertical: "brandboost",
          method: payload.method,
          date: payload.date,
          notes: `${planSummary} | UTR: ${payload.utr_ref}`,
        });
        cashbookNote = cb.ok ? " + synced to Cashbook" : "";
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
      title="BrandBoost Rate Card & Retainers"
      subtitle={`Internal ${internalBrandBoostPackages.length}-package rate card (Page 1 terms only) & active retainer management`}
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          {/* BrandBoost Rate Card */}
          <div className="glass-card rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[#6E142C]">
                  BrandBoost Catalogue ({internalBrandBoostPackages.length} Packages)
                </h2>
                <p className="text-xs text-[#6B5A60]">
                  Client-shareable pricing &amp; deliverables • Internal percentage splits remain strictly hidden
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={downloadCataloguePdf}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#FDE2E7] hover:bg-[#FFF1F3] text-[#6E142C] px-3.5 py-2 text-xs font-bold shadow-xs"
                >
                  <Printer className="h-3.5 w-3.5 text-[#8B1E3F]" />
                  Download PDF Catalogue
                </button>
                <button
                  type="button"
                  onClick={downloadCataloguePng}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3.5 py-2 text-xs font-bold shadow"
                >
                  <Download className="h-3.5 w-3.5" />
                  Shareable PNG
                </button>
                {permissions.canManageClients && (
                  <button
                    type="button"
                    onClick={shareAllBrandBoostWhatsapp}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold shadow"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    WhatsApp All
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {internalBrandBoostPackages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="rounded-xl border border-[#FDE2E7] bg-[#FFF8F9] p-3.5 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-extrabold text-[#6E142C]">{pkg.plan_name}</p>
                      <span className="shrink-0 rounded-full bg-white border border-[#FDE2E7] px-2 py-0.5 text-[11px] font-black text-[#8B1E3F]">
                        ₹{pkg.default_unit_price.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5E4A51] mt-1 leading-relaxed">
                      {pkg.description}
                    </p>
                  </div>
                  {permissions.canManageClients && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => copyPackageForClient(pkg)}
                        className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#FDE2E7] px-2.5 py-1 text-[11px] font-bold text-[#6E142C] hover:bg-[#FFF1F3]"
                      >
                        {copiedId === pkg.id ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedId === pkg.id ? "Copied" : "Copy Quote"}
                      </button>
                      <a
                        href={`https://wa.me/?text=${encodeURIComponent(
                          `Namaste! *TK Web Solutions — ${pkg.plan_name}*\nPrice: ₹${pkg.default_unit_price.toLocaleString("en-IN")}\nIncludes: ${pkg.description}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-[#8B1E3F] text-white px-2.5 py-1 text-[11px] font-bold hover:opacity-90"
                      >
                        WhatsApp
                      </a>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-[#FFF1F3]/80 border border-[#FDE2E7] p-3.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1.5">
                Standard Display Terms
              </p>
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-1 text-[11px] text-[#5E4A51] list-disc pl-4">
                {BRANDBOOST_CATALOG_TERMS.map((term, i) => (
                  <li key={i}>{term}</li>
                ))}
              </ul>
            </div>
          </div>

          {permissions.canManageClients && (
            <>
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
                  </div>

                  {/* 1-Tap Mail & WhatsApp */}
                  <div className="pt-2 border-t border-[#FFF1F3]">
                    <ClientCommunicationActions
                      invoice={clientInvoice}
                      settings={data.settings}
                      onDone={refreshData}
                      notify={notify}
                      compact
                      showAdvanceActions
                      sourceType="client"
                      clientTable="brandboost_clients"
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
            </>
          )}
        </div>
      )}

      {paymentTarget && data && (
        <RecordPaymentModal
          title={paymentTarget.business_name}
          suggestedAmount={Math.max(
            0,
            paymentTarget.monthly_retainer -
              (paymentTarget.payments || [])
                .filter((p) => p.status === "SUCCESS")
                .reduce((s, p) => s + Number(p.amount), 0)
          )}
          totalValue={paymentTarget.monthly_retainer}
          paidAmount={(paymentTarget.payments || [])
            .filter((p) => p.status === "SUCCESS")
            .reduce((s, p) => s + Number(p.amount), 0)}
          invoice={brandboostToInvoice(paymentTarget, data.settings)}
          settings={data.settings}
          notify={notify}
          onDone={refreshData}
          initialTab={paymentModalTab}
          defaultPreset={paymentModalPreset}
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

            {formError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Client Contact Name *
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
                  Brand / Business Name (or NIL)
                </label>
                <input
                  placeholder="e.g. IRG Group or NIL"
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
            <ComboPlanRows
              title="Combo Plans & Services"
              defaultVertical="brandboost"
              plans={form.plans}
              onChange={(plans) => setForm((f) => ({ ...f, plans }))}
            />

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
                {saving ? "Saving..." : editingClient ? "Save Changes" : "Save Retainer"}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
