"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Download,
  Edit3,
  FileSpreadsheet,
  Filter,
  IndianRupee,
  Loader2,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  AgencyFundAndPayoutsPanel,
  BikePetrolLogPanel,
  CustomUpiLinkPanel,
} from "@/components/FinanceOperationsPanels";
import { useVault } from "@/components/VaultProvider";
import {
  exportBrandedPdfReport,
  exportCsvReport,
  exportExcelWorkbook,
} from "@/lib/exportUtils";
import { formatIstRelativeAndExact } from "@/lib/istTime";
import { parseApiResponse } from "@/lib/safeFetch";
import { CashbookCategory, CashbookEntry, CashbookEntryType, CashbookPaymentMode } from "@/types/vault";

const CATEGORIES: CashbookCategory[] = [
  "Client Payment",
  "Hosting/Domain",
  "Ads",
  "Software/API",
  "Equipment",
  "Travel",
  "Salary/Team",
  "Misc",
];

const VERTICALS: Array<{ value: CashbookEntry["vertical"]; label: string }> = [
  { value: "webcraft", label: "WebCraft" },
  { value: "brandboost", label: "BrandBoost" },
  { value: "tapserve", label: "TapServe" },
  { value: "general", label: "General / Agency" },
];

const PAYMENT_MODES: Array<{ value: CashbookPaymentMode; label: string }> = [
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank Transfer" },
  { value: "cash", label: "Cash" },
];

interface EntryFormState {
  entry_type: CashbookEntryType;
  amount: string;
  party_name: string;
  category: CashbookCategory;
  vertical: CashbookEntry["vertical"];
  payment_mode: CashbookPaymentMode;
  entry_date: string;
  notes: string;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const DEFAULT_FORM = (): EntryFormState => ({
  entry_type: "income",
  amount: "",
  party_name: "",
  category: "Client Payment",
  vertical: "webcraft",
  payment_mode: "upi",
  entry_date: getTodayIso(),
  notes: "",
});

function FinanceCashbookInner() {
  const { data, refreshData, notify } = useVault();
  const searchParams = useSearchParams();
  const [financeTab, setFinanceTab] = useState<
    "cashbook" | "agency_payouts" | "petrol" | "upi_links"
  >("cashbook");

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (
      tab === "cashbook" ||
      tab === "agency_payouts" ||
      tab === "petrol" ||
      tab === "upi_links"
    ) {
      setFinanceTab(tab);
    }
  }, [searchParams]);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "income" | "expense">("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [monthFilter, setMonthFilter] = useState<string>("");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<EntryFormState>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const entries = useMemo(() => data?.cashbook_entries || [], [data]);

  const currentMonthPrefix = useMemo(() => {
    const now = new Date();
    const ist = new Date(now.getTime() + 5.5 * 3600000);
    return ist.toISOString().slice(0, 7);
  }, []);

  const summary = useMemo(() => {
    let totalIncome = 0;
    let totalExpense = 0;
    let monthIncome = 0;
    let monthExpense = 0;

    entries.forEach((e) => {
      const amt = Number(e.amount || 0);
      const isMonth = (e.entry_date || "").startsWith(currentMonthPrefix);
      if (e.entry_type === "income") {
        totalIncome += amt;
        if (isMonth) monthIncome += amt;
      } else {
        totalExpense += amt;
        if (isMonth) monthExpense += amt;
      }
    });

    return {
      totalIncome,
      totalExpense,
      netBalance: totalIncome - totalExpense,
      monthIncome,
      monthExpense,
      monthNet: monthIncome - monthExpense,
    };
  }, [entries, currentMonthPrefix]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (typeFilter !== "all" && e.entry_type !== typeFilter) return false;
      if (categoryFilter !== "all" && e.category !== categoryFilter) return false;
      if (monthFilter && !(e.entry_date || "").startsWith(monthFilter)) return false;
      if (dateFrom && (e.entry_date || "") < dateFrom) return false;
      if (dateTo && (e.entry_date || "") > dateTo) return false;
      if (q) {
        const hay = `${e.party_name} ${e.category} ${e.vertical} ${e.payment_mode} ${e.notes || ""} ${e.entry_date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, search, typeFilter, categoryFilter, monthFilter, dateFrom, dateTo]);

  const filteredTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    filteredEntries.forEach((e) => {
      const amt = Number(e.amount || 0);
      if (e.entry_type === "income") income += amt;
      else expense += amt;
    });
    return { income, expense, net: income - expense };
  }, [filteredEntries]);

  const openCreateModal = (presetType: CashbookEntryType = "income") => {
    setEditingId(null);
    setForm({
      ...DEFAULT_FORM(),
      entry_type: presetType,
      category: presetType === "income" ? "Client Payment" : "Misc",
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (entry: CashbookEntry) => {
    setEditingId(entry.id);
    setForm({
      entry_type: entry.entry_type,
      amount: String(entry.amount),
      party_name: entry.party_name,
      category: entry.category,
      vertical: entry.vertical,
      payment_mode: entry.payment_mode,
      entry_date: entry.entry_date || getTodayIso(),
      notes: entry.notes || "",
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedAmount = Number(form.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError("Please enter a valid amount greater than ₹0.");
      return;
    }
    if (!form.party_name.trim()) {
      setFormError("Please enter Party / Person Name (Kisne diya / Kisko diya).");
      return;
    }

    setSaving(true);
    try {
      const payload = editingId
        ? {
            id: editingId,
            entry_type: form.entry_type,
            amount: parsedAmount,
            party_name: form.party_name.trim(),
            category: form.category,
            vertical: form.vertical,
            payment_mode: form.payment_mode,
            entry_date: form.entry_date || getTodayIso(),
            notes: form.notes.trim(),
          }
        : {
            entry_type: form.entry_type,
            amount: parsedAmount,
            party_name: form.party_name.trim(),
            category: form.category,
            vertical: form.vertical,
            payment_mode: form.payment_mode,
            entry_date: form.entry_date || getTodayIso(),
            notes: form.notes.trim(),
          };

      const res = await fetch("/api/cashbook", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const parsed = await parseApiResponse(res);

      if (!parsed.ok) {
        const msg = parsed.error || `Request failed with status ${parsed.status}.`;
        setFormError(msg);
        notify("Cashbook Save Failed", msg, "error");
        return;
      }

      notify(
        editingId ? "Entry Updated" : "Entry Recorded",
        `${form.party_name.trim()} • ₹${parsedAmount.toLocaleString("en-IN")}`,
        "success"
      );
      setModalOpen(false);
      await refreshData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error saving cashbook entry.";
      setFormError(msg);
      notify("Cashbook Error", msg, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (entry: CashbookEntry) => {
    setDeletingId(entry.id);
    try {
      const res = await fetch(`/api/cashbook?id=${encodeURIComponent(entry.id)}`, {
        method: "DELETE",
      });
      const parsed = await parseApiResponse(res);
      if (!parsed.ok) {
        notify("Delete Failed", parsed.error || `Delete failed (${parsed.status})`, "error");
        return;
      }
      notify(
        "Entry Deleted",
        `${entry.party_name} (₹${Number(entry.amount).toLocaleString("en-IN")})`,
        "info"
      );
      await refreshData();
    } catch (err) {
      notify(
        "Delete Error",
        err instanceof Error ? err.message : "Failed to delete entry.",
        "error"
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportCsv = async () => {
    await exportCsvReport({
      filename: `TK-Cashbook-${monthFilter || "All"}-${getTodayIso()}.csv`,
      headers: [
        "Date",
        "Type",
        "Party / Person",
        "Category",
        "Vertical",
        "Mode",
        "Amount (INR)",
        "Notes",
      ],
      rows: filteredEntries.map((e) => [
        e.entry_date,
        e.entry_type.toUpperCase(),
        e.party_name,
        e.category,
        e.vertical.toUpperCase(),
        e.payment_mode.toUpperCase(),
        e.entry_type === "income" ? Number(e.amount) : -Number(e.amount),
        e.notes || "",
      ]),
      audit: {
        vertical: "finance",
        scope: `Cashbook CSV (${filteredEntries.length} rows)`,
        rowCount: filteredEntries.length,
      },
    });
    notify("CSV Exported", `${filteredEntries.length} cashbook rows exported.`, "success");
  };

  const handleExportExcel = async () => {
    if (!data) return;
    await exportExcelWorkbook({
      filename: `TK-Cashbook-${monthFilter || "All"}-${getTodayIso()}.xlsx`,
      reportTitle: "Finance & Cashbook (Hisab-Kitab)",
      settings: data.settings,
      sheets: [
        {
          name: "Cashbook Ledger",
          headers: [
            "Date",
            "Type",
            "Party / Person",
            "Category",
            "Vertical",
            "Payment Mode",
            "Income (INR)",
            "Expense (INR)",
            "Notes",
          ],
          rows: filteredEntries.map((e) => [
            e.entry_date,
            e.entry_type === "income" ? "INCOME (RECEIVED)" : "EXPENSE (SPENT)",
            e.party_name,
            e.category,
            e.vertical.toUpperCase(),
            e.payment_mode.toUpperCase(),
            e.entry_type === "income" ? Number(e.amount) : 0,
            e.entry_type === "expense" ? Number(e.amount) : 0,
            e.notes || "",
          ]),
        },
        {
          name: "Monthly Summary",
          headers: ["Metric", "Value (INR)"],
          rows: [
            ["Filtered Total Income", filteredTotals.income],
            ["Filtered Total Expense", filteredTotals.expense],
            ["Filtered Net Balance / Profit", filteredTotals.net],
            ["This Month Income", summary.monthIncome],
            ["This Month Expense", summary.monthExpense],
            ["This Month Net", summary.monthNet],
          ],
        },
      ],
      audit: {
        vertical: "finance",
        scope: `Cashbook Excel (${filteredEntries.length} rows)`,
        rowCount: filteredEntries.length,
      },
    });
    notify("Excel Exported", `${filteredEntries.length} cashbook rows exported.`, "success");
  };

  const handleExportPdf = async () => {
    if (!data) return;
    await exportBrandedPdfReport({
      title: "Finance & Cashbook (Hisab-Kitab)",
      subtitle: monthFilter ? `Filtered Month: ${monthFilter}` : "Income & Expense Statement",
      settings: data.settings,
      summaryChips: [
        { label: "Total Income", value: `₹${filteredTotals.income.toLocaleString("en-IN")}` },
        { label: "Total Expense", value: `₹${filteredTotals.expense.toLocaleString("en-IN")}` },
        { label: "Net Profit / Balance", value: `₹${filteredTotals.net.toLocaleString("en-IN")}` },
        { label: "Transactions", value: String(filteredEntries.length) },
      ],
      sections: [
        {
          name: "Cashbook Transactions",
          headers: ["Date", "Type", "Party / Person", "Category", "Vertical", "Mode", "Amount (₹)", "Notes"],
          rows: filteredEntries.map((e) => [
            e.entry_date,
            e.entry_type.toUpperCase(),
            e.party_name,
            e.category,
            e.vertical.toUpperCase(),
            e.payment_mode.toUpperCase(),
            `${e.entry_type === "income" ? "+" : "-"}₹${Number(e.amount).toLocaleString("en-IN")}`,
            e.notes || "—",
          ]),
        },
      ],
      audit: {
        vertical: "finance",
        scope: `Cashbook PDF (${filteredEntries.length} rows)`,
        rowCount: filteredEntries.length,
      },
    });
  };

  return (
    <AppShell
      title="Finance, Agency Fund, Petrol & UPI"
      subtitle="Cashbook • 20% Agency Fund & Team Payouts • Bike Petrol / KM Log • Custom UPI QR Links"
    >
      <div className="no-print flex flex-wrap gap-2 mb-6">
        {[
          { id: "cashbook", label: "Cashbook Ledger" },
          { id: "agency_payouts", label: "20% Agency Fund & Payouts" },
          { id: "petrol", label: "Bike Petrol & KM Log" },
          { id: "upi_links", label: "Custom UPI Link & QR" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() =>
              setFinanceTab(tab.id as "cashbook" | "agency_payouts" | "petrol" | "upi_links")
            }
            className={`min-h-[38px] rounded-2xl px-3.5 py-2 text-xs font-bold transition ${
              financeTab === tab.id
                ? "bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white shadow"
                : "bg-white border border-[#FDE2E7] text-[#6E142C] hover:bg-[#FFF1F3]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {financeTab === "agency_payouts" ? (
        <AgencyFundAndPayoutsPanel />
      ) : financeTab === "petrol" ? (
        <BikePetrolLogPanel />
      ) : financeTab === "upi_links" ? (
        <CustomUpiLinkPanel />
      ) : (
        <>
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 mb-6">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            onClick={() => openCreateModal("income")}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-md hover:opacity-95 transition"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Add Income</span>
          </button>
          <button
            onClick={() => openCreateModal("expense")}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white border border-[#F3C6D0] px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#8B1E3F] shadow-sm hover:bg-[#FFF1F3] transition"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Add Expense</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#FDE2E7] px-3 py-2 text-xs font-semibold text-[#5E4A51] hover:bg-[#FFF1F3] hover:text-[#8B1E3F] transition"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#FDE2E7] px-3 py-2 text-xs font-semibold text-[#5E4A51] hover:bg-[#FFF1F3] hover:text-[#8B1E3F] transition"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export Excel
          </button>
          <button
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#F3C6D0] px-3 py-2 text-xs font-semibold text-[#8B1E3F] hover:bg-[#FDE2E7] transition"
          >
            <Download className="h-3.5 w-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      {/* Auto-Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#FDE2E7] p-5 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#6B5A60]">
              Total Income
            </span>
            <span className="h-9 w-9 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <ArrowDownLeft className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-emerald-700">
            ₹{summary.totalIncome.toLocaleString("en-IN")}
          </p>
          <p className="text-xs text-[#6B5A60] mt-1">
            All recorded client &amp; cash inflows
          </p>
        </div>

        <div className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#FDE2E7] p-5 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#6B5A60]">
              Total Expense
            </span>
            <span className="h-9 w-9 rounded-2xl bg-[#FFF1F3] text-[#8B1E3F] flex items-center justify-center">
              <ArrowUpRight className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-[#8B1E3F]">
            ₹{summary.totalExpense.toLocaleString("en-IN")}
          </p>
          <p className="text-xs text-[#6B5A60] mt-1">
            Hosting, ads, APIs, team &amp; travel
          </p>
        </div>

        <div className="rounded-3xl bg-gradient-to-br from-[#FFF1F3] to-white border border-[#F3C6D0] p-5 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#6E142C]">
              Net Balance / Profit
            </span>
            <span className="h-9 w-9 rounded-2xl bg-[#8B1E3F] text-white flex items-center justify-center">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p
            className={`text-2xl font-extrabold ${
              summary.netBalance >= 0 ? "text-[#1F171A]" : "text-rose-700"
            }`}
          >
            {summary.netBalance < 0 ? "-" : ""}₹{Math.abs(summary.netBalance).toLocaleString("en-IN")}
          </p>
          <p className="text-xs text-[#6B5A60] mt-1">
            Income minus Expense ({entries.length} entries)
          </p>
        </div>

        <div className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#FDE2E7] p-5 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#6B5A60]">
              This Month ({currentMonthPrefix})
            </span>
            <span className="h-9 w-9 rounded-2xl bg-[#FFF1F3] text-[#8B1E3F] flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-[#1F171A]">
            {summary.monthNet < 0 ? "-" : ""}₹{Math.abs(summary.monthNet).toLocaleString("en-IN")}
          </p>
          <p className="text-xs text-[#6B5A60] mt-1">
            In: <span className="font-semibold text-emerald-700">₹{summary.monthIncome.toLocaleString("en-IN")}</span>{" "}
            • Out: <span className="font-semibold text-[#8B1E3F]">₹{summary.monthExpense.toLocaleString("en-IN")}</span>
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#FDE2E7] p-4 mb-5 shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B5A60] mb-1">
              Search Party / Notes
            </label>
            <div className="relative">
              <Search className="h-4 w-4 text-[#9A858C] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search party, category, notes..."
                className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] pl-9 pr-3 py-2 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B5A60] mb-1">
              Type
            </label>
            <div className="flex rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] p-1 gap-1">
              {(["all", "income", "expense"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-bold capitalize transition ${
                    typeFilter === t
                      ? "bg-[#8B1E3F] text-white shadow-sm"
                      : "text-[#5E4A51] hover:bg-[#FFF1F3]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B5A60] mb-1">
              Category
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
            >
              <option value="all">All Categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B5A60] mb-1">
              Month
            </label>
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
            />
          </div>

          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B5A60] mb-1">
                From / To
              </label>
              <div className="flex gap-1">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-1/2 rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-2 py-2 text-xs text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                  title="From Date"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-1/2 rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-2 py-2 text-xs text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                  title="To Date"
                />
              </div>
            </div>
          </div>
        </div>

        {(search || typeFilter !== "all" || categoryFilter !== "all" || monthFilter || dateFrom || dateTo) && (
          <div className="mt-3 pt-3 border-t border-[#FFF1F3] flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E4A51]">
            <div className="flex items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-[#8B1E3F]" />
              <span>
                Showing <strong>{filteredEntries.length}</strong> matching transactions • Income{" "}
                <strong className="text-emerald-700">₹{filteredTotals.income.toLocaleString("en-IN")}</strong> • Expense{" "}
                <strong className="text-[#8B1E3F]">₹{filteredTotals.expense.toLocaleString("en-IN")}</strong> • Net{" "}
                <strong>₹{filteredTotals.net.toLocaleString("en-IN")}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setTypeFilter("all");
                setCategoryFilter("all");
                setMonthFilter("");
                setDateFrom("");
                setDateTo("");
              }}
              className="text-xs font-bold text-[#8B1E3F] hover:underline"
            >
              Reset Filters
            </button>
          </div>
        )}
      </div>

      {/* Transactions Table */}
      <div className="rounded-3xl bg-white/95 backdrop-blur-xl border border-[#FDE2E7] shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FFF1F3] text-[11px] font-bold uppercase tracking-wider text-[#6E142C] border-b border-[#FDE2E7]">
                <th className="px-4 py-3.5">Date</th>
                <th className="px-4 py-3.5">Type</th>
                <th className="px-4 py-3.5">Party / Person</th>
                <th className="px-4 py-3.5">Category &amp; Vertical</th>
                <th className="px-4 py-3.5">Mode</th>
                <th className="px-4 py-3.5 text-right">Amount</th>
                <th className="px-4 py-3.5">Notes</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#FFF1F3] text-sm">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-[#6B5A60]">
                    No cashbook entries match your current filter. Click{" "}
                    <span className="font-semibold text-[#8B1E3F]">Add Income</span> or{" "}
                    <span className="font-semibold text-[#8B1E3F]">Add Expense</span> to log one.
                  </td>
                </tr>
              ) : (
                filteredEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#FFF9FA] transition-colors">
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 font-semibold text-[#1F171A]">
                        <Calendar className="h-3.5 w-3.5 text-[#8B1E3F]" />
                        {entry.entry_date}
                      </div>
                      <div className="text-[11px] text-[#9A858C]">
                        Logged {formatIstRelativeAndExact(entry.created_at)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {entry.entry_type === "income" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                          <ArrowDownLeft className="h-3 w-3" />
                          INCOME
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF1F3] border border-[#F3C6D0] px-2.5 py-0.5 text-[11px] font-bold text-[#8B1E3F]">
                          <ArrowUpRight className="h-3 w-3" />
                          EXPENSE
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-[#1F171A]">
                      {entry.party_name}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-[#1F171A]">{entry.category}</div>
                      <span className="inline-block mt-0.5 rounded-md bg-[#FFF1F3] px-2 py-0.5 text-[10px] font-bold uppercase text-[#8B1E3F]">
                        {entry.vertical}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className="rounded-lg border border-[#FDE2E7] bg-white px-2.5 py-1 text-xs font-bold uppercase text-[#5E4A51]">
                        {entry.payment_mode}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3.5 whitespace-nowrap text-right font-extrabold ${
                        entry.entry_type === "income" ? "text-emerald-700" : "text-[#8B1E3F]"
                      }`}
                    >
                      {entry.entry_type === "income" ? "+" : "-"}₹
                      {Number(entry.amount).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3.5 max-w-xs text-xs text-[#5E4A51]">
                      {entry.notes || "—"}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(entry)}
                          className="rounded-xl p-2 text-[#5E4A51] hover:bg-[#FFF1F3] hover:text-[#8B1E3F] transition"
                          title="Edit Entry"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === entry.id}
                          onClick={() => handleDelete(entry)}
                          className="rounded-xl p-2 text-[#5E4A51] hover:bg-rose-50 hover:text-rose-700 transition disabled:opacity-50"
                          title="Delete Entry"
                        >
                          {deletingId === entry.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Cashbook Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/40 backdrop-blur-sm p-4"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-3xl bg-white border border-[#F3C6D0] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white">
              <div className="flex items-center gap-2.5">
                <IndianRupee className="h-5 w-5" />
                <h3 className="font-bold text-base">
                  {editingId ? "Edit Cashbook Entry" : "Add Cashbook Entry (Hisab-Kitab)"}
                </h3>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="rounded-xl p-1.5 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
              {formError && (
                <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5E4A51] mb-1.5">
                  Entry Type *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        entry_type: "income",
                        category: prev.category === "Misc" ? "Client Payment" : prev.category,
                      }))
                    }
                    className={`flex items-center justify-center gap-2 rounded-2xl border py-2.5 text-sm font-bold transition ${
                      form.entry_type === "income"
                        ? "bg-emerald-600 border-emerald-600 text-white shadow-sm"
                        : "bg-white border-[#FDE2E7] text-[#5E4A51] hover:bg-[#FFF1F3]"
                    }`}
                  >
                    <ArrowDownLeft className="h-4 w-4" />
                    Income / Received
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        entry_type: "expense",
                        category: prev.category === "Client Payment" ? "Misc" : prev.category,
                      }))
                    }
                    className={`flex items-center justify-center gap-2 rounded-2xl border py-2.5 text-sm font-bold transition ${
                      form.entry_type === "expense"
                        ? "bg-[#8B1E3F] border-[#8B1E3F] text-white shadow-sm"
                        : "bg-white border-[#FDE2E7] text-[#5E4A51] hover:bg-[#FFF1F3]"
                    }`}
                  >
                    <ArrowUpRight className="h-4 w-4" />
                    Expense / Spent
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#5E4A51] mb-1.5">
                    Amount (₹) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    placeholder="e.g. 5000"
                    className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3.5 py-2.5 text-sm font-bold text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#5E4A51] mb-1.5">
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.entry_date}
                    onChange={(e) => setForm({ ...form, entry_date: e.target.value })}
                    className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3.5 py-2.5 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5E4A51] mb-1.5">
                  Party / Person Name ({form.entry_type === "income" ? "Kisne Diya" : "Kisko Diya"}) *
                </label>
                <input
                  type="text"
                  required
                  value={form.party_name}
                  onChange={(e) => setForm({ ...form, party_name: e.target.value })}
                  placeholder={
                    form.entry_type === "income"
                      ? "e.g. Hotel Amar Palace / Manoj Singh"
                      : "e.g. Vercel / Meta Ads / Hostinger / Anirudh"
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3.5 py-2.5 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#5E4A51] mb-1.5">
                    Category
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value as CashbookCategory })
                    }
                    className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2.5 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#5E4A51] mb-1.5">
                    Related Vertical
                  </label>
                  <select
                    value={form.vertical}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        vertical: e.target.value as CashbookEntry["vertical"],
                      })
                    }
                    className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2.5 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                  >
                    {VERTICALS.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#5E4A51] mb-1.5">
                    Payment Mode
                  </label>
                  <select
                    value={form.payment_mode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        payment_mode: e.target.value as CashbookPaymentMode,
                      })
                    }
                    className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3 py-2.5 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5E4A51] mb-1.5">
                  Notes / UTR Reference
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Optional remarks, invoice number, or UTR reference..."
                  className="w-full rounded-xl border border-[#FDE2E7] bg-[#FFF9FA] px-3.5 py-2 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-[#FDE2E7] px-4 py-2 text-sm font-semibold text-[#5E4A51] hover:bg-[#FFF1F3]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] px-5 py-2 text-sm font-semibold text-white shadow-md hover:opacity-95 disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {saving ? "Saving..." : editingId ? "Save Changes" : "Save Entry"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </>
      )}
    </AppShell>
  );
}

export default function FinanceCashbookPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-[#6B5A60]">Loading Finance Vault...</div>}>
      <FinanceCashbookInner />
    </Suspense>
  );
}
