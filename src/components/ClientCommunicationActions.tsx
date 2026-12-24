"use client";

import React, { useState } from "react";
import { BellRing, Loader2, Mail, MessageCircle, Sparkles, Star } from "lucide-react";
import {
  buildWhatsAppAdvanceUrl,
  buildWhatsAppInvoiceUrl,
  buildWhatsAppReminderUrl,
  computeAdvanceAmount,
  computeInvoiceTotals,
} from "@/lib/messaging";
import { parseApiResponse } from "@/lib/safeFetch";
import { AppSettings, Invoice } from "@/types/vault";

export function ClientCommunicationActions({
  invoice,
  settings,
  onDone,
  notify,
  compact = false,
  showAdvanceActions = false,
  sourceType = "invoice",
  clientTable,
}: {
  invoice: Invoice;
  settings: AppSettings;
  onDone?: () => Promise<void>;
  notify: (
    title: string,
    description?: string,
    tone?: "success" | "error" | "info",
    chime?: boolean
  ) => void;
  compact?: boolean;
  showAdvanceActions?: boolean;
  sourceType?: "invoice" | "client";
  clientTable?: "webcraft_clients" | "brandboost_clients" | "properties";
}) {
  const [sending, setSending] = useState<
    "invoice" | "reminder" | "advance_mail" | "wa" | "advance_wa" | "review_wa" | "review_mail" | null
  >(null);
  const { due } = computeInvoiceTotals(invoice);
  const advanceAmount = computeAdvanceAmount(invoice);

  const invoicePayload = {
    invoice_id: invoice.id,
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
  };

  async function sendEmail(mode: "invoice" | "reminder" | "advance") {
    if (!invoice.client_email) {
      notify("Client Email Missing", "Add the client's email address first to send mail.", "error");
      return;
    }
    setSending(
      mode === "advance" ? "advance_mail" : mode === "reminder" ? "reminder" : "invoice"
    );
    try {
      const res = await fetch("/api/invoices/send-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to_email: invoice.client_email,
          ...invoicePayload,
          reminder_only: mode === "reminder",
          advance_request: mode === "advance",
          advance_amount: mode === "advance" ? advanceAmount : undefined,
        }),
      });
      const parsed = await parseApiResponse(res);
      if (!parsed.ok) {
        notify("Email Failed", parsed.error || "Could not send email via Resend.", "error");
        return;
      }
      notify(
        mode === "advance"
          ? "50% Advance Email Sent"
          : mode === "reminder"
            ? "Reminder Email Sent"
            : "Invoice Email Sent",
        `Delivered to ${invoice.client_email}`,
        "success",
        true
      );
      if (onDone) await onDone();
    } catch {
      notify("Network Error", "Could not reach /api/invoices/send-email", "error");
    } finally {
      setSending(null);
    }
  }

  async function openWhatsApp(mode: "invoice" | "reminder" | "advance") {
    if (!invoice.client_phone) {
      notify("Phone Missing", "Add client's phone / WhatsApp number first.", "error");
      return;
    }
    setSending(mode === "advance" ? "advance_wa" : "wa");
    let pdfUrl: string | null = null;
    try {
      const res = await fetch("/api/invoices/share-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...invoicePayload, reminder_only: mode === "reminder" }),
      });
      if (res.ok) {
        const json = await res.json();
        pdfUrl = json.url || null;
      }
    } catch {
      pdfUrl = null;
    } finally {
      setSending(null);
    }

    const url =
      mode === "advance"
        ? buildWhatsAppAdvanceUrl(invoice, settings, advanceAmount, pdfUrl)
        : mode === "reminder"
          ? buildWhatsAppReminderUrl(invoice, settings, pdfUrl)
          : buildWhatsAppInvoiceUrl(invoice, settings, pdfUrl);
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
      const subjectLabel =
        mode === "advance"
          ? `50% Advance Request (₹${advanceAmount.toLocaleString("en-IN")}) — ${invoice.invoice_number}`
          : mode === "reminder"
            ? `Payment Reminder — ${invoice.invoice_number} (Due ₹${due.toLocaleString("en-IN")})`
            : `Official Invoice — ${invoice.invoice_number}`;
      const previewText =
        mode === "advance"
          ? `WhatsApp 50% advance request of ₹${advanceAmount.toLocaleString("en-IN")} sent to ${invoice.client_name} (${invoice.business_name}).${pdfUrl ? ` Link: ${pdfUrl}` : ""}`
          : mode === "reminder"
            ? `WhatsApp pending reminder for ${invoice.invoice_number} (Balance ₹${due.toLocaleString("en-IN")}) opened for ${invoice.client_name}.`
            : `WhatsApp invoice ${invoice.invoice_number} (Total ₹${invoice.total_amount.toLocaleString("en-IN")}) opened for ${invoice.client_name}.`;
      fetch("/api/comms/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "whatsapp",
          category: mode === "advance" || mode === "reminder" ? "update" : "update",
          priority: mode === "reminder" ? "high" : "normal",
          audience: "client_shareable",
          recipient_name: `${invoice.client_name}${invoice.business_name ? ` (${invoice.business_name})` : ""}`,
          recipient_phone: invoice.client_phone,
          recipient_email: invoice.client_email || undefined,
          subject: subjectLabel,
          full_message: previewText,
          attachment_filename: pdfUrl ? `${invoice.invoice_number}.pdf` : undefined,
          source_type: sourceType,
          source_id: invoice.id,
          deep_link: pdfUrl || "/billing",
        }),
      }).catch(() => undefined);
    }
  }

  async function sendGoogleReview(channel: "whatsapp" | "email") {
    const target = channel === "whatsapp" ? invoice.client_phone : invoice.client_email;
    if (!target) {
      notify(
        channel === "whatsapp" ? "Phone Missing" : "Email Missing",
        `Add client's ${channel === "whatsapp" ? "WhatsApp number" : "email address"} first.`,
        "error"
      );
      return;
    }
    const serviceTag =
      invoice.items?.[0]?.service ||
      (invoice.vertical === "tapserve"
        ? "TapServe"
        : invoice.vertical === "brandboost"
          ? "BrandBoost"
          : "WebCraft");
    setSending(channel === "whatsapp" ? "review_wa" : "review_mail");
    try {
      const res = await fetch("/api/reviews/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: invoice.client_name,
          contact_target: target,
          channel,
          service_tag: serviceTag,
          source_type: sourceType,
          source_id: invoice.id,
          client_table: clientTable,
        }),
      });
      const parsed = await parseApiResponse<{ waUrl?: string }>(res);
      if (!parsed.ok) {
        notify("Review Link Failed", parsed.error || "Could not prepare review request.", "error");
        return;
      }
      if (channel === "whatsapp" && parsed.data.waUrl) {
        window.open(parsed.data.waUrl, "_blank", "noopener,noreferrer");
      }
      notify(
        "Google Review Request Logged",
        `${serviceTag} review link dispatched via ${channel.toUpperCase()}.`,
        "success",
        true
      );
      if (onDone) await onDone();
    } catch {
      notify("Network Error", "Could not reach /api/reviews/send", "error");
    } finally {
      setSending(null);
    }
  }

  const btnCls = compact
    ? "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold"
    : "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        disabled={sending !== null}
        onClick={() => sendEmail("invoice")}
        className={`${btnCls} bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 text-white disabled:opacity-50`}
        title="Send Branded Invoice Email via Resend"
      >
        {sending === "invoice" ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Mail className="h-3 w-3" />
        )}
        <span>{sending === "invoice" ? "Sending..." : "Send Mail"}</span>
      </button>

      <button
        type="button"
        disabled={sending !== null}
        onClick={() => openWhatsApp("invoice")}
        className={`${btnCls} bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50`}
        title="Send Invoice Summary on WhatsApp"
      >
        {sending === "wa" ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <MessageCircle className="h-3 w-3" />
        )}
        <span>WhatsApp</span>
      </button>

      {due > 0 && (
        <>
          <button
            type="button"
            disabled={sending !== null}
            onClick={() => sendEmail("reminder")}
            className={`${btnCls} bg-[#FFF1F3] border border-[#F3C6D0] hover:bg-[#FDE2E7] text-[#8B1E3F] disabled:opacity-50`}
            title="Send Pending Payment Reminder Email"
          >
            {sending === "reminder" ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <BellRing className="h-3 w-3" />
            )}
            <span>{sending === "reminder" ? "Sending..." : "Remind Mail"}</span>
          </button>

          <button
            type="button"
            disabled={sending !== null}
            onClick={() => openWhatsApp("reminder")}
            className={`${btnCls} bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-800 disabled:opacity-50`}
            title="Send Pending Balance Reminder on WhatsApp"
          >
            <BellRing className="h-3 w-3" />
            <span>Remind WA</span>
          </button>

          {showAdvanceActions && advanceAmount > 0 && (
            <>
              <button
                type="button"
                disabled={sending !== null}
                onClick={() => sendEmail("advance")}
                className={`${btnCls} bg-[#6E142C] hover:bg-[#8B1E3F] text-white disabled:opacity-50`}
                title="Send 50% Advance Payment Request Email via Resend"
              >
                {sending === "advance_mail" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                <span>{sending === "advance_mail" ? "Sending..." : "Advance Mail"}</span>
              </button>

              <button
                type="button"
                disabled={sending !== null}
                onClick={() => openWhatsApp("advance")}
                className={`${btnCls} bg-[#FFF1F3] border border-[#8B1E3F]/40 hover:bg-[#FDE2E7] text-[#6E142C] disabled:opacity-50`}
                title="Send 50% Advance Request on WhatsApp"
              >
                {sending === "advance_wa" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <MessageCircle className="h-3 w-3 text-[#8B1E3F]" />
                )}
                <span>Advance WA</span>
              </button>
            </>
          )}
        </>
      )}

      <button
        type="button"
        disabled={sending !== null}
        onClick={() => sendGoogleReview("whatsapp")}
        className={`${btnCls} bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 disabled:opacity-50`}
        title="Send service-aware Google Review link on WhatsApp"
      >
        {sending === "review_wa" ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Star className="h-3 w-3 text-amber-600" />
        )}
        <span>{invoice.google_review_sent_at ? "Review WA ✓" : "Review WA"}</span>
      </button>

      {invoice.client_email && (
        <button
          type="button"
          disabled={sending !== null}
          onClick={() => sendGoogleReview("email")}
          className={`${btnCls} bg-white border border-[#F3C6D0] hover:bg-[#FFF1F3] text-[#6E142C] disabled:opacity-50`}
          title="Email service-aware Google Review link via Resend"
        >
          {sending === "review_mail" ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Star className="h-3 w-3 text-[#8B1E3F]" />
          )}
          <span>Review Mail</span>
        </button>
      )}
    </div>
  );
}
