"use client";

import React, { useState } from "react";
import { AlertCircle, FileText, Loader2, Mail, Send, X } from "lucide-react";
import { parseApiResponse } from "@/lib/safeFetch";

export interface SendPdfEmailModalProps {
  docType: "invoice" | "client_agreement" | "team_agreement";
  docId: string;
  docNumber: string;
  pdfFilename: string;
  defaultToEmail: string;
  defaultGreeting: string;
  defaultSubject: string;
  defaultMessageBody: string;
  onClose: () => void;
  onSuccess: (info: { to: string; pdf_emailed_at?: string }) => Promise<void> | void;
}

export function SendPdfEmailModal({
  docType,
  docId,
  docNumber,
  pdfFilename,
  defaultToEmail,
  defaultGreeting,
  defaultSubject,
  defaultMessageBody,
  onClose,
  onSuccess,
}: SendPdfEmailModalProps) {
  const [toEmail, setToEmail] = useState(defaultToEmail);
  const [greeting, setGreeting] = useState(defaultGreeting);
  const [subject, setSubject] = useState(defaultSubject);
  const [messageBody, setMessageBody] = useState(defaultMessageBody);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!toEmail.trim() || !toEmail.includes("@")) {
      setError("Please enter a valid recipient email address.");
      return;
    }
    if (!greeting.trim()) {
      setError("Greeting cannot be empty.");
      return;
    }
    if (!subject.trim()) {
      setError("Email subject cannot be empty.");
      return;
    }
    if (!messageBody.trim()) {
      setError("Email message body cannot be empty.");
      return;
    }

    setSending(true);
    try {
      const res = await fetch("/api/billing/send-document-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doc_type: docType,
          doc_id: docId,
          to_email: toEmail.trim(),
          greeting: greeting.trim(),
          subject: subject.trim(),
          message_body: messageBody.trim(),
        }),
      });
      const parsed = await parseApiResponse<{ to?: string; pdf_emailed_at?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.error || "Failed to send email with PDF attachment.");
        return;
      }
      await onSuccess({
        to: parsed.data.to || toEmail.trim(),
        pdf_emailed_at: parsed.data.pdf_emailed_at,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error sending PDF email.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/40 backdrop-blur-sm p-4 overflow-y-auto">
      <form
        noValidate
        onSubmit={handleSend}
        className="w-full max-w-lg bg-white rounded-3xl p-5 sm:p-6 shadow-2xl border border-[#FDE2E7] space-y-3.5 my-8"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#6E142C] flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#8B1E3F]" />
              Send Email With PDF Attachment
            </h3>
            <p className="text-xs text-[#6B5A60] mt-0.5">
              {docNumber} • Real binary PDF generated &amp; attached automatically
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#6B5A60] hover:bg-[#FFF1F3]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-[#FFF1F3] border border-[#F3C6D0] px-3.5 py-2.5 flex items-center gap-2.5 text-xs">
          <FileText className="h-4 w-4 text-[#8B1E3F] shrink-0" />
          <div className="min-w-0">
            <span className="font-bold text-[#6E142C]">Attachment Ready:</span>{" "}
            <span className="font-mono text-[#1F171A] break-all">{pdfFilename}</span>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
            Recipient Email *
          </label>
          <input
            type="email"
            value={toEmail}
            onChange={(e) => setToEmail(e.target.value)}
            placeholder="name@domain.com"
            className="w-full min-h-[42px] rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
            Greeting (Editable) *
          </label>
          <input
            value={greeting}
            onChange={(e) => setGreeting(e.target.value)}
            placeholder="Namaste Rahul ji,"
            className="w-full min-h-[42px] rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm font-medium"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
            Email Subject *
          </label>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
            Message Body (Editable) *
          </label>
          <textarea
            rows={4}
            value={messageBody}
            onChange={(e) => setMessageBody(e.target.value)}
            className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs leading-relaxed"
          />
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="min-h-[42px] rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60] hover:bg-[#FFF1F3]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={sending}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-5 py-2 text-xs font-bold shadow disabled:opacity-60"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {sending ? "Sending PDF Email..." : "Send Email With PDF"}
          </button>
        </div>
      </form>
    </div>
  );
}
