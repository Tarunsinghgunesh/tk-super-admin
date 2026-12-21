"use client";

import React, { useState } from "react";
import {
  Check,
  Copy,
  IndianRupee,
  Loader2,
  Mail,
  MessageCircle,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { buildWhatsAppAdvanceUrl } from "@/lib/messaging";
import { parseApiResponse } from "@/lib/safeFetch";
import { AppSettings, Invoice } from "@/types/vault";

export interface PaymentInputPayload {
  date: string;
  method: string;
  utr_ref: string;
  amount: number;
  status: "SUCCESS" | "PENDING";
  sync_cashbook?: boolean;
}

const METHODS = [
  "UPI (Google Pay / PhonePe / Paytm)",
  "Razorpay (UPI)",
  "Cash",
  "Bank Transfer",
];

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

export function RecordPaymentModal({
  title,
  suggestedAmount,
  totalValue,
  paidAmount = 0,
  invoice,
  settings,
  notify,
  onDone,
  initialTab = "record",
  defaultPreset,
  onClose,
  onSubmit,
}: {
  title: string;
  suggestedAmount?: number;
  totalValue?: number;
  paidAmount?: number;
  invoice?: Invoice;
  settings?: AppSettings;
  notify?: (
    title: string,
    description?: string,
    tone?: "success" | "error" | "info",
    chime?: boolean
  ) => void;
  onDone?: () => Promise<void>;
  initialTab?: "record" | "advance_request";
  defaultPreset?: "advance50" | "full";
  onClose: () => void;
  onSubmit: (payload: PaymentInputPayload) => Promise<void>;
}) {
  const effectiveTotal = totalValue ?? invoice?.total_amount ?? suggestedAmount ?? 0;
  const dueAmount = Math.max(0, effectiveTotal - paidAmount);
  const advanceAmount =
    paidAmount <= 0
      ? Math.round(effectiveTotal * 0.5)
      : Math.round(dueAmount * 0.5);

  const initialAmount =
    defaultPreset === "advance50" && advanceAmount > 0
      ? String(advanceAmount)
      : suggestedAmount && suggestedAmount > 0
        ? String(suggestedAmount)
        : "";

  const [tab, setTab] = useState<"record" | "advance_request">(initialTab);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState(METHODS[0]);
  const [utrRef, setUtrRef] = useState("");
  const [amount, setAmount] = useState(initialAmount);
  const [status, setStatus] = useState<"SUCCESS" | "PENDING">("SUCCESS");
  const [syncCashbook, setSyncCashbook] = useState(true);
  const [saving, setSaving] = useState(false);

  const [sendingMail, setSendingMail] = useState(false);
  const [openingWa, setOpeningWa] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);

  const canSendAdvance = Boolean(invoice && settings);
  const upiVpa = settings?.default_upi_vpa?.trim() || "tarun.8240@ptyes";
  const remainingAfterAdvance = Math.max(0, effectiveTotal - paidAmount - advanceAmount);
  const upiUri = `upi://pay?pa=${encodeURIComponent(upiVpa)}&pn=TK%20Web%20Solutions&am=${advanceAmount}&cu=INR`;

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!amount || Number(amount) <= 0) return;
    setSaving(true);
    try {
      await onSubmit({
        date,
        method,
        utr_ref: utrRef.trim() || "N/A",
        amount: Number(amount),
        status,
        sync_cashbook: syncCashbook,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSendAdvanceEmail() {
    if (!invoice || !settings) return;
    if (!invoice.client_email) {
      notify?.(
        "Client Email Missing",
        "Edit the client record to add their email address before sending.",
        "error"
      );
      return;
    }

    setSendingMail(true);
    try {
      const res = await fetch("/api/invoices/send-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to_email: invoice.client_email,
          invoice_number: invoice.invoice_number,
          invoice_date: invoice.invoice_date || invoice.created_at.slice(0, 10),
          due_date: invoice.due_date,
          client_name: invoice.client_name,
          business_name: invoice.business_name,
          client_phone: invoice.client_phone,
          lead_id: invoice.lead_id,
          items: invoice.items,
          payments: invoice.payments || [],
          subtotal: invoice.subtotal,
          gst_rate: invoice.gst_rate,
          gst_amount: invoice.gst_amount,
          total_amount: invoice.total_amount,
          advance_request: true,
          advance_amount: advanceAmount,
        }),
      });
      const parsed = await parseApiResponse(res);
      if (!parsed.ok) {
        notify?.("Advance Email Failed", parsed.error || "Could not send email via Resend.", "error");
        return;
      }
      notify?.(
        "50% Advance Email Sent",
        `${formatINR(advanceAmount)} request delivered to ${invoice.client_email}`,
        "success",
        true
      );
      if (onDone) await onDone();
    } catch {
      notify?.("Network Error", "Could not reach /api/invoices/send-email", "error");
    } finally {
      setSendingMail(false);
    }
  }

  async function handleSendAdvanceWhatsApp() {
    if (!invoice || !settings) return;
    if (!invoice.client_phone) {
      notify?.(
        "Phone Missing",
        "Edit the client record to add their WhatsApp / phone number first.",
        "error"
      );
      return;
    }

    setOpeningWa(true);
    let pdfUrl: string | null = null;
    try {
      const res = await fetch("/api/invoices/share-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoice_number: invoice.invoice_number,
          invoice_date: invoice.invoice_date || invoice.created_at.slice(0, 10),
          due_date: invoice.due_date,
          client_name: invoice.client_name,
          business_name: invoice.business_name,
          client_phone: invoice.client_phone,
          lead_id: invoice.lead_id,
          items: invoice.items,
          payments: invoice.payments || [],
          subtotal: invoice.subtotal,
          gst_rate: invoice.gst_rate,
          gst_amount: invoice.gst_amount,
          total_amount: invoice.total_amount,
          reminder_only: true,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        pdfUrl = json.url || null;
      }
    } catch {
      pdfUrl = null;
    } finally {
      setOpeningWa(false);
    }

    const url = buildWhatsAppAdvanceUrl(invoice, settings, advanceAmount, pdfUrl);
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  function handleCopyUpi() {
    navigator.clipboard.writeText(upiVpa);
    setCopiedUpi(true);
    setTimeout(() => setCopiedUpi(false), 1800);
  }

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/40 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-4 my-6">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[#6E142C] flex items-center gap-2">
            <IndianRupee className="h-4 w-4 text-[#8B1E3F]" />
            Payment &amp; 50% Advance — {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1 text-[#6B5A60] hover:bg-[#FFF1F3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {canSendAdvance && (
          <div className="grid grid-cols-2 rounded-2xl bg-[#FFF1F3] border border-[#FDE2E7] p-1 gap-1">
            <button
              type="button"
              onClick={() => setTab("record")}
              className={`rounded-xl py-2 text-xs font-bold transition ${
                tab === "record"
                  ? "bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white shadow-sm"
                  : "text-[#6E142C] hover:bg-[#FDE2E7]/60"
              }`}
            >
              Record Payment Received
            </button>
            <button
              type="button"
              onClick={() => setTab("advance_request")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                tab === "advance_request"
                  ? "bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white shadow-sm"
                  : "text-[#6E142C] hover:bg-[#FDE2E7]/60"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Request 50% Advance
            </button>
          </div>
        )}

        {tab === "record" ? (
          <form onSubmit={handleFormSubmit} className="space-y-4">
            {(advanceAmount > 0 || dueAmount > 0) && (
              <div className="flex flex-wrap items-center gap-2">
                {advanceAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmount(String(advanceAmount))}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#FFF1F3] border border-[#F3C6D0] hover:bg-[#FDE2E7] px-3 py-1.5 text-[11px] font-bold text-[#8B1E3F]"
                  >
                    <Sparkles className="h-3 w-3" />
                    Fill 50% Advance ({formatINR(advanceAmount)})
                  </button>
                )}
                {dueAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmount(String(dueAmount))}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 px-3 py-1.5 text-[11px] font-bold text-emerald-800"
                  >
                    Fill Full Due ({formatINR(dueAmount)})
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#4A3B40] mb-1">
                  Payment Date
                </label>
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#4A3B40] mb-1">
                  Amount Received (₹)
                </label>
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 5000"
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-[#4A3B40] mb-1">
                Payment Method
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-semibold"
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#4A3B40] mb-1">
                  UTR / Reference No.
                </label>
                <input
                  value={utrRef}
                  onChange={(e) => setUtrRef(e.target.value)}
                  placeholder="e.g. 349519223793"
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#4A3B40] mb-1">
                  Transaction Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as "SUCCESS" | "PENDING")}
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-bold"
                >
                  <option value="SUCCESS">SUCCESS</option>
                  <option value="PENDING">PENDING</option>
                </select>
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-2xl bg-[#FFF1F3]/75 border border-[#FDE2E7] px-3.5 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={syncCashbook}
                onChange={(e) => setSyncCashbook(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#8B1E3F]"
              />
              <span className="text-xs text-[#4A3B40] leading-snug">
                <strong className="text-[#6E142C] inline-flex items-center gap-1">
                  <Wallet className="h-3.5 w-3.5 text-[#8B1E3F]" />
                  Also add Income entry to Finance / Cashbook
                </strong>
                <span className="block text-[11px] text-[#6B5A60]">
                  Logs this payment as Client Payment (Income) in /finance when status is SUCCESS.
                </span>
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60] hover:bg-[#FFF1F3]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? "Recording..." : "Save Payment"}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#FFF1F3] border border-[#F3C6D0] p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="space-y-1.5 text-xs w-full">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#8B1E3F]">
                  50% Advance Payment Request
                </p>
                <p className="text-[#5E4A51]">
                  Total Cost: <strong className="text-[#1F171A]">{formatINR(effectiveTotal)}</strong>
                </p>
                <p className="text-sm font-extrabold text-[#6E142C]">
                  50% Advance: {formatINR(advanceAmount)}
                </p>
                <p className="text-[#5E4A51]">
                  Remaining Balance:{" "}
                  <strong className="text-[#1F171A]">{formatINR(remainingAfterAdvance)}</strong>
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#4A3B40]">
                  <span>UPI:</span>
                  <code className="rounded bg-white border border-[#F3C6D0] px-1.5 py-0.5 font-bold text-[#8B1E3F]">
                    {upiVpa}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyUpi}
                    className="rounded p-1 hover:bg-white text-[#8B1E3F]"
                    title="Copy UPI ID"
                  >
                    {copiedUpi ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <p className="text-[11px] text-[#6B5A60]">
                  9079368240 • Tarun Singh
                </p>
              </div>

              <div className="shrink-0 bg-white rounded-2xl p-2.5 border border-[#F3C6D0] text-center">
                <QRCodeSVG value={upiUri} size={104} level="M" fgColor="#1F171A" bgColor="#FFFFFF" />
                <p className="text-[10px] font-extrabold text-[#8B1E3F] mt-1">
                  Scan {formatINR(advanceAmount)}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-white border border-[#FDE2E7] px-3.5 py-2.5 text-xs text-[#5E4A51] italic">
              &ldquo;Advance confirm hote hi hum aaj hi kaam start kar denge.&rdquo;
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={sendingMail || openingWa}
                onClick={handleSendAdvanceEmail}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 text-white px-4 py-2.5 text-xs font-bold disabled:opacity-50"
              >
                {sendingMail ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Mail className="h-4 w-4" />
                )}
                <span>{sendingMail ? "Sending Mail..." : "Send Advance Mail (Resend)"}</span>
              </button>

              <button
                type="button"
                disabled={sendingMail || openingWa}
                onClick={handleSendAdvanceWhatsApp}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-bold disabled:opacity-50"
              >
                {openingWa ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MessageCircle className="h-4 w-4" />
                )}
                <span>{openingWa ? "Preparing WA..." : "Send Advance WhatsApp"}</span>
              </button>
            </div>

            {advanceAmount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setAmount(String(advanceAmount));
                  setTab("record");
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#FFF1F3] border border-[#8B1E3F]/40 hover:bg-[#FDE2E7] text-[#6E142C] px-4 py-2.5 text-xs font-extrabold transition"
              >
                <IndianRupee className="h-4 w-4 text-[#8B1E3F]" />
                <span>Record 50% Advance Paid ({formatINR(advanceAmount)})</span>
              </button>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60] hover:bg-[#FFF1F3]"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
