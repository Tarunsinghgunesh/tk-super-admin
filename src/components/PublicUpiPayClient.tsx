"use client";

import React from "react";
import { QRCodeSVG } from "qrcode.react";
import { CheckCircle2, Copy, ExternalLink, ShieldCheck } from "lucide-react";

interface PublicUpiPayClientProps {
  clientName: string;
  serviceLabel: string;
  referenceNo: string;
  amount: number;
  vpa: string;
  upiUri: string;
  preparedBy: string;
}

export function PublicUpiPayClient({
  clientName,
  serviceLabel,
  referenceNo,
  amount,
  vpa,
  upiUri,
  preparedBy,
}: PublicUpiPayClientProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopyVpa = async () => {
    try {
      await navigator.clipboard.writeText(vpa);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF5F7] text-[#1F171A] flex flex-col">
      <div className="h-2 w-full bg-gradient-to-r from-[#D90429] via-[#E11D48] to-[#8B1E3F]" />
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-3xl bg-white border border-[#FBCFE8] shadow-[0_20px_60px_-15px_rgba(139,30,63,0.18)] overflow-hidden">
          <div className="bg-gradient-to-r from-[#FFF1F3] to-white px-6 py-5 border-b border-[#FBCFE8] flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#D90429]">
                TK Web Solutions • Direct UPI
              </p>
              <h1 className="text-xl font-black tracking-tight text-[#6E142C] mt-0.5">
                Official Payment Link
              </h1>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
              <ShieldCheck className="w-3.5 h-3.5" />
              Verified
            </span>
          </div>

          <div className="p-6 space-y-5">
            <div className="rounded-2xl bg-[#FFF8F9] border border-[#FBCFE8] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#6E565E]">
                <span>Client</span>
                <span className="font-bold text-[#1F171A]">{clientName}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-[#6E565E]">
                <span>Service</span>
                <span className="font-semibold text-[#1F171A] text-right">{serviceLabel}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-[#6E565E]">
                <span>Reference</span>
                <span className="font-mono text-[#6E142C] font-semibold">{referenceNo}</span>
              </div>
              <div className="pt-2 border-t border-[#FBCFE8] flex items-baseline justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#6E565E]">
                  Payable Amount
                </span>
                <span className="text-2xl font-black text-[#D90429]">
                  ₹{amount.toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#FBCFE8] bg-white p-5">
              <QRCodeSVG value={upiUri} size={196} level="M" includeMargin />
              <p className="mt-3 text-xs font-medium text-[#6E565E] text-center">
                Scan with PhonePe, Google Pay, Paytm or BHIM
              </p>
              <button
                type="button"
                onClick={handleCopyVpa}
                className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#FFF1F3] hover:bg-[#FFE4E8] border border-[#FBCFE8] px-3 py-1.5 text-xs font-semibold text-[#6E142C] transition"
              >
                {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? "UPI ID Copied" : vpa}</span>
              </button>
            </div>

            <div className="space-y-2.5">
              <a
                href={upiUri}
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#D90429] to-[#8B1E3F] text-white font-bold py-3.5 px-4 shadow-md hover:opacity-95 transition"
              >
                <span>Open UPI App & Pay ₹{amount.toLocaleString("en-IN")}</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <a
                href={`https://wa.me/919079368240?text=${encodeURIComponent(
                  `Namaste TK Web Solutions, I have completed UPI payment of ₹${amount} for ${serviceLabel} (Ref: ${referenceNo}). Please verify & share receipt.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-[#FBCFE8] bg-[#FFF8F9] hover:bg-[#FFF1F3] text-[#6E142C] font-bold py-3 px-4 text-sm transition"
              >
                Share Screenshot / UTR on WhatsApp
              </a>
            </div>

            <p className="text-[11px] text-center text-[#7D666E]">
              Prepared by {preparedBy} • Bharatpur, Rajasthan
            </p>
          </div>
        </div>
      </main>
      <div className="h-2 w-full bg-gradient-to-r from-[#8B1E3F] via-[#E11D48] to-[#D90429]" />
    </div>
  );
}
