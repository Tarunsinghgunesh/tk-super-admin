"use client";

import React, { useState } from "react";
import { IndianRupee, X } from "lucide-react";

export interface PaymentInputPayload {
  date: string;
  method: string;
  utr_ref: string;
  amount: number;
  status: "SUCCESS" | "PENDING";
}

const METHODS = [
  "UPI (Google Pay / PhonePe / Paytm)",
  "Razorpay (UPI)",
  "Cash",
  "Bank Transfer",
];

export function RecordPaymentModal({
  title,
  suggestedAmount,
  onClose,
  onSubmit,
}: {
  title: string;
  suggestedAmount?: number;
  onClose: () => void;
  onSubmit: (payload: PaymentInputPayload) => Promise<void>;
}) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState(METHODS[0]);
  const [utrRef, setUtrRef] = useState("");
  const [amount, setAmount] = useState(suggestedAmount && suggestedAmount > 0 ? String(suggestedAmount) : "");
  const [status, setStatus] = useState<"SUCCESS" | "PENDING">("SUCCESS");
  const [saving, setSaving] = useState(false);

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
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/40 backdrop-blur-sm p-4">
      <form
        onSubmit={handleFormSubmit}
        className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[#6E142C] flex items-center gap-2">
            <IndianRupee className="h-4 w-4 text-[#8B1E3F]" />
            Record Payment — {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1 text-[#6B5A60] hover:bg-[#FFF1F3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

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

        <div className="flex justify-end gap-2 pt-2">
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
            className="rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold"
          >
            {saving ? "Recording..." : "Save Payment"}
          </button>
        </div>
      </form>
    </div>
  );
}
