"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CalendarClock, FileSpreadsheet, FileText, Globe, Plus, Printer } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook } from "@/lib/exportUtils";
import { WebCraftClient } from "@/types/vault";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

function daysUntil(dateStr: string): number {
  const diff = new Date(dateStr).getTime() - Date.now();
  return Math.ceil(diff / 86400000);
}

export default function WebCraftPage() {
  const { data, loading, refreshData, notify } = useVault();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    client_name: "",
    business_name: "",
    domain: "",
    tech_stack: "Next.js 15 + Tailwind + Supabase",
    project_value: "35000",
    paid_amount: "15000",
    renewal_date: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    hosting_status: "healthy" as WebCraftClient["hosting_status"],
    status: "active" as WebCraftClient["status"],
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/webcraft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        project_value: Number(form.project_value),
        paid_amount: Number(form.paid_amount),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Create Failed", json.error || "Check input fields", "error");
      return;
    }
    setModalOpen(false);
    setForm({
      client_name: "",
      business_name: "",
      domain: "",
      tech_stack: "Next.js 15 + Tailwind + Supabase",
      project_value: "35000",
      paid_amount: "15000",
      renewal_date: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
      hosting_status: "healthy",
      status: "active",
    });
    notify("WebCraft Client Added", `${json.client.business_name} saved.`);
    await refreshData();
  }

  async function handleQuickPayMilestone(client: WebCraftClient) {
    const res = await fetch("/api/webcraft", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: client.id,
        paid_amount: client.project_value,
        hosting_status: "healthy",
      }),
    });
    if (res.ok) {
      notify("Milestone Paid", `${client.business_name} marked 100% paid.`);
      await refreshData();
    }
  }

  async function handleUpdateHosting(id: string, hosting_status: WebCraftClient["hosting_status"]) {
    const res = await fetch("/api/webcraft", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, hosting_status }),
    });
    if (res.ok) {
      notify("Hosting Status Updated", hosting_status.replace("_", " ").toUpperCase());
      await refreshData();
    }
  }

  async function handleExport(format: "xlsx" | "pdf", single?: WebCraftClient) {
    if (!data) return;
    const list = single ? [single] : data.webcraft_clients;
    const rows = list.map((c) => [
      c.business_name,
      c.client_name,
      c.domain,
      c.tech_stack,
      c.renewal_date,
      c.hosting_status.replace("_", " ").toUpperCase(),
      c.project_value,
      c.paid_amount,
      Math.max(0, c.project_value - c.paid_amount),
      c.status.toUpperCase(),
    ]);

    const sheet = {
      name: "WebCraft Clients",
      headers: [
        "Business",
        "Client",
        "Domain",
        "Tech Stack",
        "Renewal Date",
        "Hosting",
        "Project Value (INR)",
        "Paid (INR)",
        "Pending Due (INR)",
        "Status",
      ],
      rows,
    };

    const scopeLabel = single ? single.business_name : "All WebCraft Clients";

    if (format === "xlsx") {
      await exportExcelWorkbook({
        filename: single ? `WebCraft-${single.domain}` : "WebCraft-All-Clients",
        reportTitle: `WebCraft Report — ${scopeLabel}`,
        settings: data.settings,
        sheets: [sheet],
        audit: { vertical: "WebCraft", scope: scopeLabel, rowCount: rows.length },
      });
      notify("Excel Exported", `${scopeLabel} (.xlsx) downloaded.`);
    } else {
      const totalDue = list.reduce(
        (s, c) => s + Math.max(0, c.project_value - c.paid_amount),
        0
      );
      await exportBrandedPdfReport({
        title: "WebCraft Clients & Hosting Report",
        subtitle: scopeLabel,
        settings: data.settings,
        summaryChips: [
          { label: "Projects", value: String(list.length) },
          { label: "Pending Dues", value: formatINR(totalDue) },
        ],
        sections: [sheet],
        audit: { vertical: "WebCraft", scope: scopeLabel, rowCount: rows.length },
      });
    }
    await refreshData();
  }

  return (
    <AppShell
      title="WebCraft Clients & Hosting"
      subtitle="Manage websites, apps, live domains, renewal countdowns & payment milestones"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#6B5A60]">
              {data.webcraft_clients.length} Active WebCraft Projects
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
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
              >
                <Plus className="h-4 w-4" />
                Add WebCraft Client
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {data.webcraft_clients.map((c) => {
              const due = Math.max(0, c.project_value - c.paid_amount);
              const pct =
                c.project_value > 0
                  ? Math.min(100, Math.round((c.paid_amount / c.project_value) * 100))
                  : 100;
              const daysLeft = daysUntil(c.renewal_date);

              return (
                <div key={c.id} className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-extrabold text-[#1F171A]">
                          {c.business_name}
                        </h3>
                        <p className="text-xs text-[#6B5A60]">{c.client_name}</p>
                      </div>
                      <select
                        value={c.hosting_status}
                        onChange={(e) =>
                          handleUpdateHosting(
                            c.id,
                            e.target.value as WebCraftClient["hosting_status"]
                          )
                        }
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase border ${
                          c.hosting_status === "healthy"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : c.hosting_status === "expiring_soon"
                              ? "bg-amber-50 text-amber-800 border-amber-200"
                              : "bg-[#FFF1F3] text-[#8B1E3F] border-[#FDE2E7]"
                        }`}
                      >
                        <option value="healthy">Healthy</option>
                        <option value="expiring_soon">Expiring Soon</option>
                        <option value="overdue">Overdue</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </div>

                    <a
                      href={`https://${c.domain}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#8B1E3F] hover:underline"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      {c.domain}
                    </a>
                    <p className="text-[11px] text-[#6B5A60] mt-1">{c.tech_stack}</p>
                  </div>

                  {/* Payment Milestones */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#6B5A60]">
                        Paid: <strong className="text-[#1F171A]">{formatINR(c.paid_amount)}</strong>
                      </span>
                      <span className="font-bold text-[#8B1E3F]">
                        Due: {formatINR(due)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#FFF1F3] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#8B1E3F] to-[#6E142C]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#6B5A60]">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3 w-3 text-[#8B1E3F]" />
                        Renewal: {c.renewal_date}
                      </span>
                      <span className={daysLeft < 0 ? "font-bold text-[#8B1E3F]" : ""}>
                        {daysLeft < 0
                          ? `${Math.abs(daysLeft)}d overdue`
                          : `${daysLeft}d left`}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#FFF1F3]">
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/billing?vertical=webcraft&client=${encodeURIComponent(c.client_name)}&business=${encodeURIComponent(c.business_name)}&amount=${due > 0 ? due : c.project_value}`}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#FFF1F3] hover:bg-[#FDE2E7] px-2.5 py-1.5 text-[11px] font-bold text-[#6E142C]"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Invoice
                      </Link>
                      <button
                        onClick={() => handleExport("xlsx", c)}
                        className="rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-1.5 text-[11px] font-bold text-[#6E142C]"
                      >
                        .xlsx
                      </button>
                      <button
                        onClick={() => handleExport("pdf", c)}
                        className="rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-1.5 text-[11px] font-bold text-[#6E142C]"
                      >
                        PDF
                      </button>
                    </div>
                    {due > 0 && (
                      <button
                        onClick={() => handleQuickPayMilestone(c)}
                        className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 text-[11px] font-bold"
                      >
                        Mark Paid
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">New WebCraft Client</h3>
            <input
              required
              placeholder="Client Name"
              value={form.client_name}
              onChange={(e) => setForm((f) => ({ ...f, client_name: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Business Name"
              value={form.business_name}
              onChange={(e) => setForm((f) => ({ ...f, business_name: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Domain (e.g. clientdomain.in)"
              value={form.domain}
              onChange={(e) => setForm((f) => ({ ...f, domain: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Tech Stack"
              value={form.tech_stack}
              onChange={(e) => setForm((f) => ({ ...f, tech_stack: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                type="number"
                placeholder="Project Value ₹"
                value={form.project_value}
                onChange={(e) => setForm((f) => ({ ...f, project_value: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
              <input
                required
                type="number"
                placeholder="Paid Amount ₹"
                value={form.paid_amount}
                onChange={(e) => setForm((f) => ({ ...f, paid_amount: e.target.value }))}
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <input
              required
              type="date"
              value={form.renewal_date}
              onChange={(e) => setForm((f) => ({ ...f, renewal_date: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold"
              >
                Save Client
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
