"use client";

import React, { useMemo, useState } from "react";
import { Download, FileSpreadsheet, History, Printer, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook } from "@/lib/exportUtils";
import { formatIstRelativeAndExact } from "@/lib/istTime";

export default function AuditHistoryPage() {
  const { data, loading, refreshData, notify } = useVault();
  const [query, setQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");

  const actions = useMemo(() => {
    if (!data) return ["ALL"];
    const unique = Array.from(new Set(data.audit_logs.map((l) => l.action)));
    return ["ALL", ...unique];
  }, [data]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.audit_logs.filter((log) => {
      if (actionFilter !== "ALL" && log.action !== actionFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.target.toLowerCase().includes(q) ||
        log.actor.toLowerCase().includes(q) ||
        (log.new_value || "").toLowerCase().includes(q) ||
        (log.old_value || "").toLowerCase().includes(q)
      );
    });
  }, [data, query, actionFilter]);

  function exportCsv() {
    const header = ["Timestamp", "Actor", "Action", "Target", "Old Value", "New Value", "IP"];
    const rows = filtered.map((l) => [
      l.created_at,
      l.actor,
      l.action,
      l.target,
      l.old_value || "",
      l.new_value || "",
      l.ip_address || "",
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tk-vault-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleExport(format: "xlsx" | "pdf") {
    if (!data) return;
    const rows = filtered.map((l) => [
      new Date(l.created_at).toLocaleString("en-IN"),
      l.actor,
      l.action,
      l.target,
      l.old_value || "—",
      l.new_value || "—",
      l.ip_address || "—",
    ]);

    const sheet = {
      name: "Audit History",
      headers: ["Timestamp", "Actor", "Action", "Target", "Old Value", "New Value", "IP"],
      rows,
    };

    const scopeLabel = `Audit Logs (${actionFilter})`;
    if (format === "xlsx") {
      await exportExcelWorkbook({
        filename: "TK-Vault-Audit-History",
        reportTitle: `Immutable Audit History — ${scopeLabel}`,
        settings: data.settings,
        sheets: [sheet],
        audit: { vertical: "Audit History", scope: scopeLabel, rowCount: rows.length },
      });
      notify("Excel Exported", `Exported ${rows.length} audit entries.`);
    } else {
      await exportBrandedPdfReport({
        title: "Immutable Audit History Report",
        subtitle: scopeLabel,
        settings: data.settings,
        summaryChips: [{ label: "Total Events", value: String(rows.length) }],
        sections: [sheet],
        audit: { vertical: "Audit History", scope: scopeLabel, rowCount: rows.length },
      });
    }
    await refreshData();
  }

  return (
    <AppShell
      title="Immutable Audit History"
      subtitle="Every commission change, kill-switch toggle, setting update, export & login attempt"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-5">
          <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
              <div className="relative flex-1 max-w-sm">
                <Search className="h-4 w-4 text-[#8B1E3F] absolute left-3 top-2.5" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search target, actor, action..."
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white pl-9 pr-3 py-2 text-xs"
                />
              </div>
              <select
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                className="rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-xs font-bold text-[#6E142C]"
              >
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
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
                onClick={exportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="glass-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#FFF1F3] border-b border-[#FDE2E7] text-[#6E142C]">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Target</th>
                    <th className="py-3 px-4">Old Value</th>
                    <th className="py-3 px-4">New Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#FFF1F3]">
                  {filtered.map((log) => (
                    <tr key={log.id} className="hover:bg-[#FFF1F3]/40">
                      <td className="py-3 px-4 font-mono text-[11px] text-[#6B5A60] whitespace-nowrap">
                        {formatIstRelativeAndExact(log.created_at)}
                      </td>
                      <td className="py-3 px-4 font-semibold">{log.actor}</td>
                      <td className="py-3 px-4">
                        <span className="rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-2.5 py-0.5 text-[10px] font-bold text-[#8B1E3F]">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#1F171A]">{log.target}</td>
                      <td className="py-3 px-4 text-[#6B5A60]">{log.old_value || "—"}</td>
                      <td className="py-3 px-4 font-medium text-[#6E142C]">
                        {log.new_value || "—"}
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-[#6B5A60]">
                        <History className="h-6 w-6 mx-auto text-[#8B1E3F] mb-1" />
                        No audit events match your filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
