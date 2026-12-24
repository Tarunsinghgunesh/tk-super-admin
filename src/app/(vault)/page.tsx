"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  IndianRupee,
  Link2,
  Megaphone,
  Plus,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { formatIstRelativeAndExact, formatIstSyncTime } from "@/lib/istTime";
import { SERVICE_CATALOG } from "@/lib/serviceCatalog";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

export default function OverviewDashboardPage() {
  const { data, session, loading, syncing, lastSyncedAt, refreshData, notify } = useVault();
  const [chartsReady, setChartsReady] = useState(false);
  const [newLinkOpen, setNewLinkOpen] = useState(false);
  const [linkForm, setLinkForm] = useState({
    label: "",
    slug: "",
    target_url: "",
    vertical: "internal" as "tapserve" | "webcraft" | "brandboost" | "internal",
  });

  useEffect(() => {
    setChartsReady(true);
  }, []);

  const metrics = useMemo(() => {
    if (!data) return null;
    const tapserveSettled = data.tapserve_ledger
      .filter((l) => l.status === "settled")
      .reduce((s, l) => s + Number(l.commission_amount), 0);
    const tapservePending = data.tapserve_ledger
      .filter((l) => l.status === "unpaid")
      .reduce((s, l) => s + Number(l.commission_amount), 0);
    const webcraftPaid = data.webcraft_clients.reduce((s, c) => s + Number(c.paid_amount), 0);
    const brandboostRetainer = data.brandboost_clients
      .filter((c) => c.status === "active")
      .reduce((s, c) => s + Number(c.monthly_retainer), 0);
    const totalAdSpend = data.brandboost_clients.reduce(
      (s, c) => s + Number(c.meta_ad_spend) + Number(c.google_ad_spend),
      0
    );
    const activeClients =
      data.properties.filter((p) => p.status !== "suspended").length +
      data.webcraft_clients.filter((w) => w.status === "active" || w.status === "maintenance")
        .length +
      data.brandboost_clients.filter((b) => b.status === "active").length;
    const pendingApprovals = data.team_tasks.filter(
      (t) => t.needs_approval && !t.approved_at
    ).length;

    const revenueByVertical = [
      { name: "TapServe", value: Math.round(tapserveSettled + tapservePending), color: "#8B1E3F" },
      { name: "WebCraft", value: Math.round(webcraftPaid), color: "#B83B5E" },
      { name: "BrandBoost", value: Math.round(brandboostRetainer), color: "#D9728C" },
    ];

    const adSpendRoas = data.brandboost_clients.map((c) => ({
      name: c.business_name.split(" ").slice(0, 2).join(" "),
      meta: c.meta_ad_spend,
      google: c.google_ad_spend,
      roas: c.roas,
    }));

    const byDate = new Map<string, number>();
    [...data.tapserve_ledger]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .forEach((entry) => {
        const day = entry.created_at.slice(5, 10);
        byDate.set(day, (byDate.get(day) || 0) + Number(entry.commission_amount));
      });
    const commissionTrend = Array.from(byDate.entries()).map(([day, commission]) => ({
      day,
      commission: Math.round(commission),
    }));

    return {
      totalRevenue: tapserveSettled + webcraftPaid + brandboostRetainer,
      tapservePending,
      totalAdSpend,
      activeClients,
      pendingApprovals,
      revenueByVertical,
      adSpendRoas,
      commissionTrend,
    };
  }, [data]);

  async function handleMarkRead(id: string, currentRead: boolean) {
    const res = await fetch("/api/inbox", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, is_read: !currentRead }),
    });
    if (res.ok) {
      await refreshData();
    }
  }

  async function handleTrackQuickLink(id: string, url: string) {
    await fetch("/api/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "track_click", id }),
    });
    window.open(url, "_blank", "noopener,noreferrer");
    await refreshData();
  }

  async function handleCreateQuickLink(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", ...linkForm }),
    });
    if (!res.ok) {
      const err = await res.json();
      notify("Could not create link", err.error || "Check slug/URL format", "error");
      return;
    }
    setLinkForm({ label: "", slug: "", target_url: "", vertical: "internal" });
    setNewLinkOpen(false);
    notify("Quick Link Added", "Tracked redirect link is now active.");
    await refreshData();
  }

  return (
    <AppShell
      title={`${session.name} — ${session.designation}`}
      subtitle={`Signed in as ${session.email} • Strict Role-Based Access`}
    >
      {loading || !data || !metrics ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="glass-card rounded-2xl h-28 animate-pulse" />
          ))}
        </div>
      ) : session.role === "media" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Link href="/team" className="glass-card rounded-2xl p-5 hover:border-[#8B1E3F]/40">
              <p className="text-xs font-bold uppercase text-[#6B5A60]">Assigned Tasks</p>
              <p className="text-3xl font-black text-[#6E142C] mt-1">{data.team_tasks.length}</p>
              <p className="text-xs text-[#8B1E3F] font-semibold mt-1">
                Update Shoot → Editing → Review → Delivered →
              </p>
            </Link>
            <Link href="/brandboost" className="glass-card rounded-2xl p-5 hover:border-[#8B1E3F]/40">
              <p className="text-xs font-bold uppercase text-[#6B5A60]">BrandBoost Packages</p>
              <p className="text-3xl font-black text-[#1F171A] mt-1">
                {SERVICE_CATALOG.filter((s) => s.vertical === "brandboost").length}
              </p>
              <p className="text-xs text-[#8B1E3F] font-semibold mt-1">
                View Rate Card &amp; Terms →
              </p>
            </Link>
            <div className="glass-pink rounded-2xl p-5">
              <p className="text-xs font-bold uppercase text-[#6E142C]">My Payouts Logged</p>
              <p className="text-3xl font-black text-[#6E142C] mt-1">
                {formatINR(
                  (data.payout_records || []).reduce((s, p) => s + Number(p.amount || 0), 0)
                )}
              </p>
              <p className="text-xs text-[#6B5A60] mt-1">
                {(data.payout_records || []).filter((p) => p.status === "paid").length} settled
              </p>
            </div>
          </div>

          <div className="glass-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-[#6E142C]">My Active Shoots &amp; Edits</h2>
              <Link href="/team" className="text-xs font-bold text-[#8B1E3F] hover:underline">
                Open Work Board →
              </Link>
            </div>
            {data.team_tasks.length === 0 ? (
              <p className="text-xs text-[#6B5A60]">No shoots or edits assigned to you right now.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.team_tasks.map((t) => (
                  <div key={t.id} className="rounded-xl border border-[#FDE2E7] bg-[#FFF8F9] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[#1F171A]">{t.title}</span>
                      <span className="rounded-full bg-[#8B1E3F] text-white px-2 py-0.5 text-[10px] font-bold uppercase">
                        {t.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5E4A51] mt-1">{t.description}</p>
                    <p className="text-[10px] text-[#8B1E3F] font-semibold mt-1">Due: {t.due_date}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {(data.team_agreements || []).length > 0 && (
            <div className="glass-pink rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#6E142C]">
                  Official Team Agreement Dispatched ({(data.team_agreements || []).length})
                </h2>
                <p className="text-xs text-[#5E4A51]">
                  Download your PDF copy &amp; acknowledge terms in Team Board.
                </p>
              </div>
              <Link
                href="/team"
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold shadow"
              >
                Open Agreement →
              </Link>
            </div>
          )}
        </div>
      ) : session.role === "account_manager" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <Link href="/finance" className="glass-card rounded-2xl p-5 hover:border-[#8B1E3F]/40">
              <p className="text-xs font-bold uppercase text-[#6B5A60]">Cashbook Entries</p>
              <p className="text-3xl font-black text-[#1F171A] mt-1">
                {(data.cashbook_entries || []).length}
              </p>
              <p className="text-xs text-[#8B1E3F] font-semibold mt-1">Manage Cashbook →</p>
            </Link>
            <Link href="/finance" className="glass-card rounded-2xl p-5 hover:border-[#8B1E3F]/40">
              <p className="text-xs font-bold uppercase text-[#6B5A60]">Bike Petrol &amp; KM</p>
              <p className="text-3xl font-black text-[#6E142C] mt-1">
                {(data.bike_petrol_logs || [])
                  .reduce((s, l) => s + Number(l.total_km || 0), 0)
                  .toFixed(0)}{" "}
                km
              </p>
              <p className="text-xs text-[#8B1E3F] font-semibold mt-1">
                {(data.bike_petrol_logs || []).length} logs recorded →
              </p>
            </Link>
            <Link href="/finance" className="glass-card rounded-2xl p-5 hover:border-[#8B1E3F]/40">
              <p className="text-xs font-bold uppercase text-[#6B5A60]">Team Payouts</p>
              <p className="text-3xl font-black text-[#1F171A] mt-1">
                {(data.payout_records || []).length}
              </p>
              <p className="text-xs text-[#8B1E3F] font-semibold mt-1">Settle &amp; Track →</p>
            </Link>
            <Link href="/finance" className="glass-pink rounded-2xl p-5 hover:border-[#8B1E3F]/40">
              <p className="text-xs font-bold uppercase text-[#6E142C]">Custom UPI QR Links</p>
              <p className="text-3xl font-black text-[#6E142C] mt-1">
                {(data.custom_upi_links || []).length}
              </p>
              <p className="text-xs text-[#8B1E3F] font-semibold mt-1">Generate &amp; Verify →</p>
            </Link>
          </div>
          <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-[#6E142C]">Account Manager Controls</h2>
              <p className="text-xs text-[#6B5A60]">
                Cashbook, 20% Agency Fund, Bike Petrol/KM Logs, Salaries/Payouts &amp; Custom UPI QR Verification. Lead/agreement scope edits remain locked to Super Admin &amp; Manager.
              </p>
            </div>
            <Link
              href="/finance"
              className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold shadow"
            >
              Open Accounts &amp; UPI Console →
            </Link>
          </div>
          {(data.team_agreements || []).length > 0 && (
            <div className="glass-pink rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#6E142C]">
                  Official Team Agreement Dispatched ({(data.team_agreements || []).length})
                </h2>
                <p className="text-xs text-[#5E4A51]">
                  Download your PDF copy &amp; acknowledge terms in Team Board.
                </p>
              </div>
              <Link
                href="/team"
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold shadow"
              >
                Open Agreement →
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Live Sync Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#FFF1F3]/80 border border-[#FDE2E7] px-3.5 sm:px-4 py-2.5">
            <span className="text-xs font-semibold text-[#5E4A51]">
              Last synced:{" "}
              <strong className="font-mono text-[#6E142C]">
                {lastSyncedAt ? formatIstSyncTime(lastSyncedAt) : "Syncing..."}
              </strong>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/comms?tab=composer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#F3C6D0] hover:bg-[#FDE2E7]/60 px-3 py-1.5 text-xs font-bold text-[#6E142C]"
              >
                <span>Timetable / Broadcast</span>
              </Link>
              <Link
                href="/comms"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#F3C6D0] hover:bg-[#FDE2E7]/60 px-3 py-1.5 text-xs font-bold text-[#8B1E3F]"
              >
                <span>Outbox &amp; Mail</span>
              </Link>
              <button
                onClick={() => refreshData()}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#FDE2E7] hover:bg-[#FDE2E7]/60 px-3 py-1.5 text-xs font-bold text-[#8B1E3F] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                <span>{syncing ? "Syncing..." : "Refresh"}</span>
              </button>
            </div>
          </div>

          {/* Top KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="glass-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#6B5A60]">
                <span>Total Revenue</span>
                <IndianRupee className="h-4 w-4 text-[#8B1E3F]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[#1F171A]">
                {formatINR(metrics.totalRevenue)}
              </p>
              <p className="mt-1 text-[11px] text-emerald-700 font-semibold">
                Settled + Active Retainers
              </p>
            </div>

            <Link
              href="/tapserve"
              className="glass-card rounded-2xl p-4 hover:border-[#8B1E3F]/40 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[#6B5A60]">
                <span>Pending TapServe</span>
                <TrendingUp className="h-4 w-4 text-[#8B1E3F]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[#8B1E3F]">
                {formatINR(metrics.tapservePending)}
              </p>
              <p className="mt-1 text-[11px] text-[#6B5A60]">
                {data.tapserve_ledger.filter((l) => l.status === "unpaid").length} unpaid orders •{" "}
                {(data.qr_scans || []).length} QR scans
              </p>
            </Link>

            <Link
              href="/brandboost"
              className="glass-card rounded-2xl p-4 hover:border-[#8B1E3F]/40 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[#6B5A60]">
                <span>Meta & Google Spend</span>
                <Megaphone className="h-4 w-4 text-[#8B1E3F]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[#1F171A]">
                {formatINR(metrics.totalAdSpend)}
              </p>
              <p className="mt-1 text-[11px] text-[#6B5A60]">Active monthly media budget</p>
            </Link>

            <div className="glass-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#6B5A60]">
                <span>Active Clients</span>
                <Users className="h-4 w-4 text-[#8B1E3F]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[#1F171A]">
                {metrics.activeClients}
              </p>
              <p className="mt-1 text-[11px] text-[#6B5A60]">Across all 3 verticals</p>
            </div>

            <Link
              href="/team"
              className="glass-pink rounded-2xl p-4 hover:border-[#8B1E3F]/40 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[#6E142C]">
                <span>Pending Approvals</span>
                <ShieldAlert className="h-4 w-4 text-[#8B1E3F]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[#6E142C]">
                {metrics.pendingApprovals}
              </p>
              <p className="mt-1 text-[11px] text-[#8B1E3F] font-semibold">
                Needs Founder Sign-off
              </p>
            </Link>
          </div>

          {/* Interactive Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="glass-card rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-sm font-bold text-[#1F171A]">Revenue by Vertical</h2>
                  <p className="text-[11px] text-[#6B5A60]">TapServe vs WebCraft vs BrandBoost</p>
                </div>
              </div>
              <div className="h-56 w-full">
                {chartsReady && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.revenueByVertical}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#FDE2E7" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#4A3B40" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#4A3B40" }} />
                      <Tooltip formatter={(val) => formatINR(Number(val ?? 0))} />
                      <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                        {metrics.revenueByVertical.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="glass-card rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-sm font-bold text-[#1F171A]">Ad Spend vs ROAS</h2>
                  <p className="text-[11px] text-[#6B5A60]">Meta + Google Spend & ROAS Multiplier</p>
                </div>
              </div>
              <div className="h-56 w-full">
                {chartsReady && (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={metrics.adSpendRoas}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#FDE2E7" />
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#4A3B40" }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 10, fill: "#4A3B40" }} />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        tick={{ fontSize: 10, fill: "#8B1E3F" }}
                      />
                      <Tooltip />
                      <Bar yAxisId="left" dataKey="meta" name="Meta Ads" stackId="ad" fill="#8B1E3F" />
                      <Bar
                        yAxisId="left"
                        dataKey="google"
                        name="Google Ads"
                        stackId="ad"
                        fill="#F4A3B8"
                        radius={[6, 6, 0, 0]}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="roas"
                        name="ROAS (x)"
                        stroke="#1F171A"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="glass-card rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-sm font-bold text-[#1F171A]">TapServe Commission Trend</h2>
                  <p className="text-[11px] text-[#6B5A60]">Daily order commission ledger</p>
                </div>
              </div>
              <div className="h-56 w-full">
                {chartsReady && (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={metrics.commissionTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#FDE2E7" />
                      <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#4A3B40" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#4A3B40" }} />
                      <Tooltip formatter={(val) => formatINR(Number(val ?? 0))} />
                      <Area
                        type="monotone"
                        dataKey="commission"
                        stroke="#8B1E3F"
                        strokeWidth={2.5}
                        fill="#FDE2E7"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* Operational Widgets Row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Needs Attention Widget */}
            <div className="glass-card rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#1F171A] flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-[#8B1E3F]" />
                  Needs Attention
                </h2>
                <span className="text-[11px] font-bold text-[#8B1E3F] bg-[#FFF1F3] px-2.5 py-0.5 rounded-full">
                  Live Queue
                </span>
              </div>
              <div className="space-y-2.5 text-xs">
                {data.properties
                  .filter((p) => p.status === "suspended")
                  .map((p) => (
                    <Link
                      key={p.id}
                      href="/tapserve"
                      className="flex items-center justify-between rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] p-3 hover:border-[#8B1E3F]/40"
                    >
                      <div>
                        <p className="font-bold text-[#6E142C]">Suspended: {p.name}</p>
                        <p className="text-[11px] text-[#6B5A60]">
                          {p.suspension_reason || "Settlement overdue"}
                        </p>
                      </div>
                      <ArrowUpRight className="h-4 w-4 text-[#8B1E3F] shrink-0" />
                    </Link>
                  ))}

                {data.invoices
                  .filter((i) => i.payment_status !== "paid")
                  .map((inv) => (
                    <Link
                      key={inv.id}
                      href="/billing"
                      className="flex items-center justify-between rounded-xl bg-white border border-[#FDE2E7] p-3 hover:bg-[#FFF1F3]/50"
                    >
                      <div>
                        <p className="font-bold text-[#1F171A]">
                          {inv.invoice_number} • {inv.business_name}
                        </p>
                        <p className="text-[11px] text-[#8B1E3F]">
                          {formatINR(inv.total_amount)} ({inv.payment_status.toUpperCase()})
                        </p>
                      </div>
                      <ArrowUpRight className="h-4 w-4 text-[#8B1E3F] shrink-0" />
                    </Link>
                  ))}

                {data.webcraft_clients
                  .filter((w) => w.hosting_status === "overdue" || w.hosting_status === "expiring_soon")
                  .map((w) => (
                    <Link
                      key={w.id}
                      href="/webcraft"
                      className="flex items-center justify-between rounded-xl bg-white border border-[#FDE2E7] p-3 hover:bg-[#FFF1F3]/50"
                    >
                      <div>
                        <p className="font-bold text-[#1F171A]">Renewal: {w.domain}</p>
                        <p className="text-[11px] text-[#6B5A60]">
                          {w.hosting_status.replace("_", " ").toUpperCase()} • {w.renewal_date}
                        </p>
                      </div>
                      <ArrowUpRight className="h-4 w-4 text-[#8B1E3F] shrink-0" />
                    </Link>
                  ))}

                {data.team_tasks
                  .filter((t) => t.needs_approval && !t.approved_at)
                  .map((t) => (
                    <Link
                      key={t.id}
                      href="/team"
                      className="flex items-center justify-between rounded-xl bg-[#FFF1F3]/80 border border-[#FDE2E7] p-3 hover:border-[#8B1E3F]/40"
                    >
                      <div>
                        <p className="font-bold text-[#6E142C]">Approval: {t.title}</p>
                        <p className="text-[11px] text-[#6B5A60]">Assignee: {t.assignee}</p>
                      </div>
                      <ArrowUpRight className="h-4 w-4 text-[#8B1E3F] shrink-0" />
                    </Link>
                  ))}
              </div>
            </div>

            {/* Unified Inbox Preview */}
            <div className="glass-card rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#1F171A]">Unified Inbox Preview</h2>
                <Link
                  href="/inbox"
                  className="text-xs font-bold text-[#8B1E3F] hover:underline"
                >
                  Open Inbox
                </Link>
              </div>
              <div className="space-y-2.5">
                {data.inbox_messages.slice(0, 4).map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl p-3 border transition-colors ${
                      msg.is_read
                        ? "bg-white border-[#FFF1F3]"
                        : "bg-[#FFF1F3]/85 border-[#FDE2E7]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white border border-[#FDE2E7] text-[#8B1E3F]">
                        {msg.channel.replace("_", " ")}
                      </span>
                      <button
                        onClick={() => handleMarkRead(msg.id, msg.is_read)}
                        className="text-[11px] font-semibold text-[#6E142C] hover:underline flex items-center gap-1"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {msg.is_read ? "Read" : "Mark Read"}
                      </button>
                    </div>
                    <p className="text-xs font-bold text-[#1F171A] mt-1.5 truncate">
                      {msg.sender_name}
                    </p>
                    <p className="text-[11px] text-[#6B5A60] truncate">{msg.subject}</p>
                    <p className="text-[10px] text-[#8B1E3F] font-semibold mt-1">
                      {formatIstRelativeAndExact(msg.created_at)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Team Activity & Quick Links */}
            <div className="glass-card rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#1F171A] flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-[#8B1E3F]" />
                  Quick Links & Team
                </h2>
                <button
                  onClick={() => setNewLinkOpen((p) => !p)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#8B1E3F] bg-[#FFF1F3] px-2.5 py-1 rounded-lg hover:bg-[#FDE2E7]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Link
                </button>
              </div>

              {newLinkOpen && (
                <form
                  onSubmit={handleCreateQuickLink}
                  className="rounded-xl bg-[#FFF1F3]/70 border border-[#FDE2E7] p-3 space-y-2"
                >
                  <input
                    required
                    placeholder="Label (e.g. TapServe Demo)"
                    value={linkForm.label}
                    onChange={(e) => setLinkForm((f) => ({ ...f, label: e.target.value }))}
                    className="w-full rounded-lg border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      placeholder="slug (a-z, 0-9, -)"
                      value={linkForm.slug}
                      onChange={(e) => setLinkForm((f) => ({ ...f, slug: e.target.value }))}
                      className="rounded-lg border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs"
                    />
                    <select
                      value={linkForm.vertical}
                      onChange={(e) =>
                        setLinkForm((f) => ({
                          ...f,
                          vertical: e.target.value as typeof linkForm.vertical,
                        }))
                      }
                      className="rounded-lg border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="internal">Internal</option>
                      <option value="tapserve">TapServe</option>
                      <option value="webcraft">WebCraft</option>
                      <option value="brandboost">BrandBoost</option>
                    </select>
                  </div>
                  <input
                    required
                    type="url"
                    placeholder="https://tkwebsolutions.in/..."
                    value={linkForm.target_url}
                    onChange={(e) => setLinkForm((f) => ({ ...f, target_url: e.target.value }))}
                    className="w-full rounded-lg border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-[#8B1E3F] text-white py-1.5 text-xs font-bold"
                  >
                    Save Quick Link
                  </button>
                </form>
              )}

              <div className="space-y-2">
                {data.quick_links.map((link) => (
                  <button
                    key={link.id}
                    onClick={() => handleTrackQuickLink(link.id, link.target_url)}
                    className="w-full flex items-center justify-between rounded-xl bg-white border border-[#FFF1F3] hover:border-[#FDE2E7] hover:bg-[#FFF1F3]/40 p-2.5 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1F171A] truncate flex items-center gap-1.5">
                        {link.label}
                        <ExternalLink className="h-3 w-3 text-[#8B1E3F] shrink-0" />
                      </p>
                      <p className="text-[11px] font-mono text-[#6B5A60] truncate">
                        /r/{link.slug}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#FFF1F3] px-2.5 py-0.5 text-[11px] font-bold text-[#8B1E3F]">
                      {link.clicks} clicks
                    </span>
                  </button>
                ))}
              </div>

              <div className="pt-2 border-t border-[#FFF1F3]">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-bold text-[#6E142C]">Recent Team Activity</p>
                  <Link href="/team" className="text-[11px] font-bold text-[#8B1E3F] hover:underline">
                    Manage Team
                  </Link>
                </div>
                <div className="space-y-2">
                  {data.team_tasks.slice(0, 3).map((t) => (
                    <div key={t.id} className="flex items-center justify-between text-xs gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[#4A3B40]">
                          <strong className="text-[#1F171A]">{t.assignee.split(" ")[0]}:</strong>{" "}
                          {t.title}
                        </p>
                        <p className="text-[10px] text-[#6B5A60]">
                          {formatIstRelativeAndExact(t.approved_at || t.created_at)}
                        </p>
                      </div>
                      <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FFF1F3] text-[#8B1E3F]">
                        {t.needs_approval ? "APPROVAL" : t.status.toUpperCase()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
