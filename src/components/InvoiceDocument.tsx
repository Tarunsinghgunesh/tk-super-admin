"use client";

import React from "react";
import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import { AppSettings, Invoice } from "@/types/vault";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

function formatDateNice(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function InvoiceDocument({
  invoice,
  settings,
}: {
  invoice: Invoice;
  settings: AppSettings;
}) {
  const payments = invoice.payments || [];
  const totalPaid = payments
    .filter((p) => p.status === "SUCCESS")
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const effectivePaid =
    payments.length > 0
      ? totalPaid
      : invoice.payment_status === "paid"
        ? invoice.total_amount
        : 0;
  const balanceDue = Math.max(0, invoice.total_amount - effectivePaid);
  const latestPayment = payments[payments.length - 1];

  const statusPill =
    balanceDue <= 0 && invoice.total_amount > 0
      ? { label: "PAID", cls: "bg-emerald-600 text-white" }
      : effectivePaid > 0
        ? { label: "PARTIALLY PAID", cls: "bg-amber-500 text-white" }
        : invoice.payment_status === "overdue"
          ? { label: "OVERDUE", cls: "bg-[#6E142C] text-white" }
          : { label: "UNPAID", cls: "bg-[#8B1E3F] text-white" };

  const upiUri = `upi://pay?pa=${encodeURIComponent(settings.default_upi_vpa)}&pn=${encodeURIComponent(settings.company_name)}&am=${balanceDue}&cu=INR&tn=${encodeURIComponent(invoice.invoice_number)}`;

  return (
    <div
      className="print-only-area bg-white rounded-2xl border border-[#F3C6D0] shadow-xl overflow-hidden text-[#1F171A]"
      style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}
    >
      <div className="p-6 sm:p-8 space-y-5">
        {/* Top Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#F3C6D0]">
          <div className="flex items-center gap-3">
            <Image
              src="/icon-192.png"
              alt={settings.company_name}
              width={48}
              height={48}
              className="h-12 w-12 rounded-xl border border-[#F3C6D0] shadow-xs"
            />
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-[#6E142C] uppercase">
                {settings.company_name}
              </h2>
              <p className="text-xs italic font-medium text-[#8B1E3F]">
                &ldquo;From Dreams.... to Digital Reality.&rdquo;
              </p>
            </div>
          </div>

          <div className="text-right">
            <p className="text-2xl font-extrabold tracking-wide text-[#6E142C]">INVOICE</p>
            <p className="text-xs font-mono font-bold text-[#1F171A] mt-0.5">
              Invoice No: {invoice.invoice_number}
            </p>
            <p className="text-[11px] text-[#5E4A51]">
              Invoice Date: {formatDateNice(invoice.invoice_date || invoice.created_at)}
            </p>
            <p className="text-[11px] text-[#5E4A51]">
              Due Date: {formatDateNice(invoice.due_date)}
            </p>
          </div>
        </div>

        {/* 2-Column Client & Payment Particulars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl border border-[#F3C6D0] bg-[#FFF1F3] p-4 space-y-1">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#8B1E3F]">
              CLIENT DETAILS
            </p>
            <p className="text-base font-extrabold text-[#1F171A]">{invoice.client_name}</p>
            <p className="text-xs font-semibold text-[#5E4A51]">{invoice.business_name}</p>
            {invoice.client_phone && (
              <p className="text-xs text-[#1F171A]">
                <span className="font-semibold text-[#8B1E3F]">Phone:</span> {invoice.client_phone}
              </p>
            )}
            {invoice.client_email && (
              <p className="text-xs text-[#1F171A]">
                <span className="font-semibold text-[#8B1E3F]">Email:</span> {invoice.client_email}
              </p>
            )}
            {invoice.client_address && (
              <p className="text-[11px] text-[#5E4A51]">{invoice.client_address}</p>
            )}
          </div>

          <div className="rounded-xl border border-[#F3C6D0] bg-[#FFF1F3] p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#8B1E3F]">
                PAYMENT PARTICULARS
              </p>
              <span
                className={`rounded-full px-3 py-0.5 text-[10px] font-extrabold uppercase ${statusPill.cls}`}
              >
                {statusPill.label}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-y-1 text-xs pt-1">
              <span className="text-[#5E4A51]">Invoice Date:</span>
              <span className="font-bold text-[#1F171A]">
                {formatDateNice(invoice.invoice_date || invoice.created_at)}
              </span>

              <span className="text-[#5E4A51]">Payment Method:</span>
              <span className="font-bold text-[#1F171A] truncate">
                {latestPayment?.method || "UPI / Bank Transfer"}
              </span>

              <span className="text-[#5E4A51]">UPI UTR / Ref:</span>
              <span className="font-mono font-bold text-[#1F171A] truncate">
                {latestPayment?.utr_ref || "—"}
              </span>

              <span className="text-[#5E4A51]">UPI ID:</span>
              <span className="font-mono font-bold text-[#8B1E3F] truncate">
                {settings.default_upi_vpa}
              </span>

              <span className="text-[#5E4A51]">Lead ID:</span>
              <span className="font-mono font-bold text-[#6E142C]">
                {invoice.lead_id || "—"}
              </span>
            </div>
          </div>
        </div>

        {/* Section Bar 1: SERVICE DETAILS */}
        <div className="rounded-xl border border-[#F3C6D0] overflow-hidden">
          <div className="bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-[11px] font-extrabold uppercase tracking-wider">
            SERVICE DETAILS
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#FFF1F3] border-b border-[#F3C6D0] text-[#6E142C] text-[10px] uppercase">
                  <th className="py-2.5 px-3 w-8">#</th>
                  <th className="py-2.5 px-3">SERVICE</th>
                  <th className="py-2.5 px-3">DESCRIPTION</th>
                  <th className="py-2.5 px-3 text-right">QTY</th>
                  <th className="py-2.5 px-3 text-right">UNIT PRICE</th>
                  <th className="py-2.5 px-3 text-right">AMOUNT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFF1F3]">
                {invoice.items.map((item, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-3 text-[#5E4A51]">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-extrabold text-[#6E142C]">
                      {item.service || item.description}
                    </td>
                    <td className="py-2.5 px-3 text-[#5E4A51]">{item.description}</td>
                    <td className="py-2.5 px-3 text-right">{item.qty}</td>
                    <td className="py-2.5 px-3 text-right">{formatINR(item.rate)}</td>
                    <td className="py-2.5 px-3 text-right font-extrabold text-[#1F171A]">
                      {formatINR(item.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Section Bar 2: PAYMENT & TRANSACTION HISTORY */}
        <div className="rounded-xl border border-[#F3C6D0] overflow-hidden">
          <div className="bg-gradient-to-r from-[#6E142C] to-[#8B1E3F] text-white px-4 py-2 text-[11px] font-extrabold uppercase tracking-wider">
            PAYMENT &amp; TRANSACTION HISTORY
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#FFF1F3] border-b border-[#F3C6D0] text-[#6E142C] text-[10px] uppercase">
                  <th className="py-2.5 px-3 w-8">#</th>
                  <th className="py-2.5 px-3">DATE</th>
                  <th className="py-2.5 px-3">METHOD</th>
                  <th className="py-2.5 px-3">UTR / REFERENCE NUMBER</th>
                  <th className="py-2.5 px-3 text-right">AMOUNT RECEIVED</th>
                  <th className="py-2.5 px-3 text-center">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFF1F3]">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-3.5 px-3 text-center text-[#5E4A51]">
                      No payment transactions recorded yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((p, idx) => (
                    <tr key={p.id || idx}>
                      <td className="py-2.5 px-3 text-[#5E4A51]">{idx + 1}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">{formatDateNice(p.date)}</td>
                      <td className="py-2.5 px-3">{p.method}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-[#1F171A]">
                        {p.utr_ref || "—"}
                      </td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-emerald-700">
                        {formatINR(p.amount)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                            p.status === "SUCCESS"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 2-Column Bottom Summary + Dynamic UPI QR */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
          <div className="rounded-xl border border-[#F3C6D0] bg-[#FFF1F3] p-4 flex flex-col justify-between space-y-2 text-xs">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#8B1E3F]">
              PAYMENT SUMMARY
            </p>
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#5E4A51]">Original Service Value:</span>
                <span className="font-bold">{formatINR(invoice.subtotal)}</span>
              </div>
              {invoice.discount_amount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount:</span>
                  <span>-{formatINR(invoice.discount_amount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#5E4A51]">
                  GST ({invoice.gst_rate === 0 ? "0% / Exempt" : `${invoice.gst_rate}%`}):
                </span>
                <span className="font-semibold">{formatINR(invoice.gst_amount)}</span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-[#F3C6D0] font-extrabold text-[#1F171A]">
                <span>Total Invoice Value:</span>
                <span>{formatINR(invoice.total_amount)}</span>
              </div>
              <div className="flex justify-between font-bold text-emerald-700">
                <span>Total Paid to Date:</span>
                <span>{formatINR(effectivePaid)}</span>
              </div>
              <div className="flex justify-between font-bold text-[#8B1E3F]">
                <span>Remaining Balance Due:</span>
                <span>{formatINR(balanceDue)}</span>
              </div>
            </div>

            <div className="rounded-lg bg-[#6E142C] text-white px-3.5 py-2 flex items-center justify-between text-xs font-extrabold mt-2">
              <span>Paid / Balance Due:</span>
              <span className="text-[#FDE2E7]">
                {formatINR(effectivePaid)} / {formatINR(balanceDue)}
              </span>
            </div>
          </div>

          {balanceDue > 0 ? (
            <div className="rounded-xl border border-[#F3C6D0] bg-[#FFF1F3] p-4 flex items-center gap-4">
              <div className="shrink-0 text-center bg-white p-2 rounded-xl border border-[#F3C6D0]">
                <QRCodeSVG
                  value={upiUri}
                  size={84}
                  level="M"
                  bgColor="#FFFFFF"
                  fgColor="#6E142C"
                />
                <p className="text-[10px] font-extrabold text-[#8B1E3F] mt-1">Scan to Pay</p>
              </div>
              <div className="text-xs space-y-1">
                <p className="font-extrabold text-[#6E142C]">
                  Balance Due: {formatINR(balanceDue)}
                </p>
                <p className="text-[11px] text-[#5E4A51] leading-relaxed">
                  Received cumulative payment of {formatINR(effectivePaid)}. Remaining outstanding
                  balance of {formatINR(balanceDue)} is due as per project milestones.
                </p>
                <p className="text-[10px] font-mono font-bold text-[#8B1E3F]">
                  UPI: {settings.default_upi_vpa}
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col justify-center items-center text-center">
              <span className="rounded-full bg-emerald-600 text-white px-3 py-1 text-xs font-extrabold">
                SETTLED IN FULL
              </span>
              <p className="text-xs text-emerald-800 font-semibold mt-2">
                Full invoice payment of {formatINR(invoice.total_amount)} has been received. Thank
                you!
              </p>
            </div>
          )}
        </div>

        {/* Terms & Founder Signature + Verified Circular Maroon Stamp */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch pt-1">
          <div className="rounded-xl border border-[#F3C6D0] bg-[#FFF1F3]/70 p-3.5 text-[10px] text-[#5E4A51] space-y-1">
            <p className="font-extrabold text-[#6E142C] text-xs">Terms &amp; Conditions</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>This invoice is system generated and verified under official business records.</li>
              <li>Services will be delivered strictly as per the agreed project deliverables.</li>
              <li>
                {invoice.notes ||
                  "For any account or billing assistance, contact our official support below."}
              </li>
              <li>Thank you for your partnership with {settings.company_name}!</li>
            </ul>
          </div>

          <div className="rounded-xl border border-[#F3C6D0] bg-[#FFF1F3]/70 p-3.5 flex items-center justify-between gap-3">
            <div>
              <Image
                src="/images/signature.webp"
                alt="Tarun Singh Signature"
                width={120}
                height={42}
                className="h-9 w-auto object-contain mb-1"
              />
              <p className="text-sm font-extrabold text-[#6E142C]">{settings.founder_name}</p>
              <p className="text-[11px] text-[#5E4A51]">Founder &amp; Authorized Signatory</p>
              <p className="text-[11px] font-semibold text-[#1F171A]">{settings.company_name}</p>
              {invoice.prepared_by && (
                <p className="text-[10px] font-bold text-[#8B1E3F] mt-1">
                  Prepared By: {invoice.prepared_by}
                </p>
              )}
            </div>

            {/* Circular TK Verified Stamp SVG (Red-Maroon & White) */}
            <svg width="78" height="78" viewBox="0 0 100 100" className="shrink-0">
              <circle cx="50" cy="50" r="44" fill="#FFFFFF" stroke="#8B1E3F" strokeWidth="2.5" />
              <circle
                cx="50"
                cy="50"
                r="38"
                fill="none"
                stroke="#8B1E3F"
                strokeWidth="1"
                strokeDasharray="3 2"
              />
              <circle cx="50" cy="50" r="24" fill="#FFF1F3" stroke="#8B1E3F" strokeWidth="1.5" />
              <text
                x="50"
                y="21"
                textAnchor="middle"
                fill="#8B1E3F"
                fontSize="6.5"
                fontWeight="800"
                letterSpacing="1"
              >
                TK WEB SOLUTIONS
              </text>
              <text x="50" y="51" textAnchor="middle" fill="#6E142C" fontSize="14" fontWeight="900">
                TK
              </text>
              <text x="50" y="61" textAnchor="middle" fill="#8B1E3F" fontSize="6.5" fontWeight="800">
                VERIFIED
              </text>
              <text
                x="50"
                y="84"
                textAnchor="middle"
                fill="#8B1E3F"
                fontSize="6"
                fontWeight="800"
                letterSpacing="0.8"
              >
                BHARATPUR • RJ
              </text>
            </svg>
          </div>
        </div>
      </div>

      {/* Maroon Bottom Bar */}
      <div className="bg-[#6E142C] text-[#FDE2E7] px-5 py-2.5 text-[11px] flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <span>
          <strong className="text-white">Web:</strong> {settings.company_website}
        </span>
        <span>
          <strong className="text-white">Phone:</strong> {settings.company_phone}
        </span>
        <span>
          <strong className="text-white">Email:</strong> {settings.company_email}
        </span>
        <span>
          <strong className="text-white">Location:</strong> Bharatpur, Rajasthan
        </span>
      </div>
    </div>
  );
}
