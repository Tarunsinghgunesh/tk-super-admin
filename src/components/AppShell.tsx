"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  BellRing,
  Building2,
  CheckSquare,
  Clock,
  Download,
  FileSpreadsheet,
  Globe,
  History,
  Inbox,
  LayoutDashboard,
  LogOut,
  MailCheck,
  Megaphone,
  Menu,
  Search,
  Settings,
  Sparkles,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from "lucide-react";
import { formatIstCompactClock, formatIstFullClock } from "@/lib/istTime";
import { canAccessRoute, TEAM_ROSTER } from "@/lib/rbac";
import { AskAiDrawer } from "./AskAiDrawer";
import { CommandSearchModal } from "./CommandSearchModal";
import { useVault } from "./VaultProvider";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/tapserve", label: "TapServe Control", icon: Building2 },
  { href: "/webcraft", label: "WebCraft Clients", icon: Globe },
  { href: "/brandboost", label: "BrandBoost & Rates", icon: Megaphone },
  { href: "/billing", label: "Invoices & Agreements", icon: FileSpreadsheet },
  { href: "/finance", label: "Cashbook, Petrol & UPI", icon: Wallet },
  { href: "/inbox", label: "Unified Inbox", icon: Inbox },
  { href: "/comms", label: "Comms, Outbox & Mail", icon: MailCheck },
  { href: "/team", label: "Team & Work Board", icon: CheckSquare },
  { href: "/history", label: "Audit History", icon: History },
  { href: "/settings", label: "Settings & Apps", icon: Settings },
];

export function AppShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    data,
    session,
    soundMuted,
    toggleMute,
    pushPermission,
    pushSubscribed,
    latestPushAlert,
    dismissPushAlert,
    togglePushNotifications,
    testPushNotification,
    canInstallPwa,
    promptInstallPwa,
  } = useVault();
  const [dismissedUrgentId, setDismissedUrgentId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [nowDate, setNowDate] = useState<Date>(() => new Date());

  useEffect(() => {
    setMounted(true);
    setNowDate(new Date());
    const timer = setInterval(() => setNowDate(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const visibleNavItems = NAV_ITEMS.filter((item) => canAccessRoute(session.role, item.href));
  const currentMember = TEAM_ROSTER.find(
    (m) => m.name.toLowerCase() === session.name.toLowerCase()
  );
  const unreadInboxCount = (data?.inbox_messages || []).filter((m) => !m.is_read).length;
  const pendingApprovalCount = (data?.team_tasks || []).filter(
    (t) => t.needs_approval && !t.approved_at
  ).length;
  const pendingLeaveCount =
    session.role === "super_admin"
      ? (data?.leave_requests || []).filter((l) => l.status === "pending").length
      : 0;
  const alertTotal = unreadInboxCount + pendingApprovalCount + pendingLeaveCount;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === "Escape") {
        setSearchOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex bg-transparent text-[#1F171A]">
      {sidebarOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-[#1F171A]/35 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:sticky top-0 left-0 z-40 h-screen w-72 shrink-0 flex flex-col bg-white/95 backdrop-blur-2xl border-r border-[#FDE2E7] transition-transform duration-200 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="px-5 py-5 flex items-center justify-between border-b border-[#FFF1F3]">
          <Link href="/" className="flex items-center gap-3">
            <Image
              src="/images/logo.webp"
              alt="TK Web Solutions"
              width={40}
              height={40}
              className="h-10 w-10 rounded-xl shadow-md border border-[#FDE2E7] bg-white object-contain p-1"
            />
            <div>
              <p className="text-sm font-extrabold tracking-tight text-[#6E142C]">
                TK Team Vault OS
              </p>
              <p className="text-[11px] font-medium text-[#6B5A60]">{session.designation}</p>
            </div>
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden rounded-lg p-1.5 text-[#6B5A60] hover:bg-[#FFF1F3]"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNavItems.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            const badge =
              item.href === "/inbox"
                ? unreadInboxCount
                : item.href === "/team"
                  ? pendingApprovalCount + pendingLeaveCount
                  : 0;

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-sm font-semibold transition-all ${
                  active
                    ? "bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white shadow-md shadow-[#8B1E3F]/20"
                    : "text-[#4A3B40] hover:bg-[#FFF1F3] hover:text-[#8B1E3F]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      active ? "bg-white text-[#8B1E3F]" : "bg-[#8B1E3F] text-white"
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#FFF1F3] space-y-2.5">
          {canInstallPwa && (
            <button
              type="button"
              onClick={promptInstallPwa}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-2 text-xs font-bold text-[#6E142C] hover:bg-[#FFE4E8] transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install Vault App</span>
            </button>
          )}
          <div className="rounded-2xl glass-pink p-3.5">
            <div className="flex items-center gap-2.5">
              <div className="relative h-10 w-10 rounded-full overflow-hidden border border-[#FBCFE8] shrink-0 bg-white">
                <Image
                  src={currentMember?.photo || "/images/team/tarun-singh.webp"}
                  alt={session.name}
                  fill
                  sizes="40px"
                  className="object-cover object-top"
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#6E142C] truncate">{session.name}</p>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8B1E3F] truncate">
                  {session.designation}
                </p>
                <p className="text-[10px] text-[#6B5A60] truncate">{session.email}</p>
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="mt-3 w-full flex items-center justify-center gap-2 rounded-xl bg-white border border-[#FDE2E7] px-3 py-2 text-xs font-semibold text-[#8B1E3F] hover:bg-[#8B1E3F] hover:text-white transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Lock & Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print sticky top-0 z-30 bg-white/85 backdrop-blur-xl border-b border-[#FDE2E7] px-4 sm:px-6 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden rounded-xl p-2 bg-[#FFF1F3] text-[#8B1E3F]"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-extrabold text-[#1F171A] truncate">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-xs text-[#6B5A60] truncate">{subtitle}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {mounted ? (
                <div
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-1.5 text-[11px] font-bold text-[#6E142C] shadow-2xs"
                  title="Live India Standard Time (Asia/Kolkata)"
                >
                  <Clock className="h-3.5 w-3.5 text-[#8B1E3F] shrink-0" />
                  <span className="hidden md:inline whitespace-nowrap tabular-nums">
                    {formatIstFullClock(nowDate)}
                  </span>
                  <span className="md:hidden whitespace-nowrap tabular-nums">
                    {formatIstCompactClock(nowDate)}
                  </span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-1.5 text-[11px] font-bold text-[#6E142C]">
                  <Clock className="h-3.5 w-3.5 text-[#8B1E3F]" />
                  <span>IST</span>
                </div>
              )}

              <button
                onClick={() => setSearchOpen(true)}
                className="flex items-center gap-2 rounded-xl bg-[#FFF1F3] hover:bg-[#FDE2E7] border border-[#FDE2E7] px-3 py-2 text-xs font-semibold text-[#6E142C] transition-colors"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Search</span>
                <kbd className="hidden md:inline-block rounded bg-white px-1.5 py-0.5 text-[10px] font-mono text-[#8B1E3F] border border-[#FDE2E7]">
                  Ctrl+K
                </kbd>
              </button>

              <button
                onClick={toggleMute}
                title={soundMuted ? "Unmute Alert Chime" : "Mute Alert Chime"}
                className={`rounded-xl p-2 border transition-colors ${
                  soundMuted
                    ? "bg-white border-[#FDE2E7] text-[#6B5A60]"
                    : "bg-[#FFF1F3] border-[#FDE2E7] text-[#8B1E3F]"
                }`}
                aria-label={soundMuted ? "Unmute Alert Tone" : "Mute Alert Tone"}
              >
                {soundMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={togglePushNotifications}
                disabled={pushPermission === "unsupported"}
                title={
                  pushPermission === "denied"
                    ? "Blocked in browser settings — allow notifications for this site"
                    : pushSubscribed
                      ? "Push Alerts Active (Click to Pause)"
                      : "Enable Push Alerts on this device"
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 border text-[11px] font-bold transition-colors disabled:opacity-50 ${
                  pushSubscribed
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-[#FFF1F3] border-[#FDE2E7] text-[#8B1E3F] hover:bg-[#FDE2E7]"
                }`}
                aria-label="Toggle Push Alerts"
              >
                <BellRing className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden xl:inline">
                  {pushSubscribed ? "Push Alerts ON" : "Enable Push Alerts"}
                </span>
              </button>

              {pushSubscribed && (
                <button
                  type="button"
                  onClick={() => testPushNotification(true)}
                  title="Send a test Web Push alert to this device"
                  className="hidden sm:inline-flex items-center gap-1 rounded-xl px-2.5 py-2 border border-[#F3C6D0] bg-white hover:bg-[#FFF1F3] text-[11px] font-bold text-[#8B1E3F] transition-colors"
                >
                  <span>Test Push</span>
                </button>
              )}

              <div className="relative">
                <button
                  onClick={() => setNotifOpen((p) => !p)}
                  className="relative rounded-xl p-2 bg-[#FFF1F3] border border-[#FDE2E7] text-[#8B1E3F] hover:bg-[#FDE2E7]"
                  aria-label="Alerts & Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {alertTotal > 0 && (
                    <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-[#8B1E3F] text-white text-[10px] font-bold flex items-center justify-center">
                      {alertTotal}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-white shadow-2xl border border-[#FDE2E7] p-4 z-50">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <p className="text-xs font-bold text-[#6E142C]">Command Alerts</p>
                      <div className="flex items-center gap-1.5">
                        {pushSubscribed && (
                          <button
                            type="button"
                            onClick={() => testPushNotification(true)}
                            className="text-[11px] font-bold px-2 py-1 rounded-lg border border-[#F3C6D0] text-[#8B1E3F] hover:bg-[#FFF1F3]"
                          >
                            Test Push
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={togglePushNotifications}
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-lg transition-colors ${
                            pushSubscribed
                              ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                              : "text-white bg-[#8B1E3F] hover:bg-[#6E142C]"
                          }`}
                        >
                          {pushSubscribed ? "Push ON (Turn OFF)" : "Enable Push Alerts"}
                        </button>
                      </div>
                    </div>
                    {pushPermission === "denied" && (
                      <p className="mb-2 rounded-xl bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-[10px] font-semibold text-rose-800">
                        Browser notifications blocked. Enable Notifications in Chrome/Safari Site Settings and disable Battery Saver restriction for reliable background alerts.
                      </p>
                    )}
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {session.role === "super_admin" &&
                        (data?.leave_requests || [])
                          .filter((l) => l.status === "pending")
                          .slice(0, 3)
                          .map((lv) => (
                            <Link
                              key={`leave-${lv.id}`}
                              href={`/team?tab=leaves&leave=${lv.id}`}
                              onClick={() => setNotifOpen(false)}
                              className="block rounded-xl bg-[#FFF1F3] border border-[#F3C6D0] p-2.5 hover:bg-[#FDE2E7]/70"
                            >
                              <p className="text-xs font-bold text-[#6E142C] truncate">
                                Leave Request: {lv.member_name} ({lv.total_days}d)
                              </p>
                              <p className="text-[11px] text-[#5E4A51] truncate">
                                {lv.start_date} to {lv.end_date} • {lv.reason}
                              </p>
                            </Link>
                          ))}
                      {(data?.team_tasks || [])
                        .filter(
                          (t) =>
                            (t.completed_at || (t.needs_approval && !t.approved_at)) &&
                            session.role === "super_admin"
                        )
                        .slice(0, 3)
                        .map((t) => (
                          <Link
                            key={`task-${t.id}`}
                            href="/team"
                            onClick={() => setNotifOpen(false)}
                            className="block rounded-xl bg-amber-50 border border-amber-200 p-2.5 hover:bg-amber-100/70"
                          >
                            <p className="text-xs font-bold text-[#6E142C] truncate">
                              {t.completed_at ? "Completed" : "Needs Approval"}: {t.title}
                            </p>
                            <p className="text-[11px] text-[#5E4A51] truncate">
                              {t.assignee} • {t.vertical.toUpperCase()}
                            </p>
                          </Link>
                        ))}
                      {(data?.inbox_messages || [])
                        .filter((m) => !m.is_read)
                        .slice(0, 4)
                        .map((m) => (
                          <Link
                            key={m.id}
                            href="/inbox"
                            onClick={() => setNotifOpen(false)}
                            className="block rounded-xl bg-[#FFF1F3]/70 p-2.5 hover:bg-[#FFF1F3]"
                          >
                            <p className="text-xs font-semibold text-[#1F171A] truncate">
                              {m.sender_name}
                            </p>
                            <p className="text-[11px] text-[#6B5A60] truncate">{m.subject}</p>
                          </Link>
                        ))}
                      {alertTotal === 0 && (
                        <p className="text-xs text-[#6B5A60] py-3 text-center">
                          All caught up! Zero unread alerts.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleLogout}
                title="Lock & Sign Out"
                aria-label="Lock & Sign Out"
                className="rounded-xl p-2 bg-[#FFF1F3] border border-[#FDE2E7] text-[#8B1E3F] hover:bg-[#8B1E3F] hover:text-white transition-colors"
              >
                <LogOut className="h-4 w-4" />
              </button>

              {session.role !== "media" && (
                <button
                  onClick={() => setAiOpen(true)}
                  className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 text-white px-3.5 py-2 text-xs font-bold shadow-md shadow-[#8B1E3F]/20 transition-all"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#FDE2E7]" />
                  <span>Ask AI</span>
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 max-w-7xl w-full mx-auto overflow-x-hidden">
          {(() => {
            const todayIso = new Date().toISOString().slice(0, 10);
            const activeUrgentNotice = (data?.communication_logs || []).find(
              (log) =>
                log.priority === "urgent" &&
                log.id !== dismissedUrgentId &&
                (!log.valid_until || log.valid_until >= todayIso) &&
                Date.now() - new Date(log.created_at).getTime() <= 48 * 60 * 60 * 1000
            );
            if (latestPushAlert) {
              return (
                <div className="no-print mb-4 rounded-2xl border border-[#8B1E3F]/30 bg-gradient-to-r from-[#FFF1F3] to-white px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-[#8B1E3F] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#6E142C] flex flex-wrap items-center gap-1.5">
                        <span className="uppercase tracking-wider rounded bg-[#8B1E3F] text-white px-1.5 py-0.5 text-[10px]">
                          {latestPushAlert.priority || "LIVE"}
                        </span>
                        <span className="truncate">{latestPushAlert.title}</span>
                        {latestPushAlert.sender && (
                          <span className="text-[11px] font-semibold text-[#5E4A51]">
                            • from {latestPushAlert.sender}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-[#1F171A] mt-0.5 line-clamp-2">
                        {latestPushAlert.excerpt || latestPushAlert.body}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={latestPushAlert.deepLink || "/comms"}
                      onClick={dismissPushAlert}
                      className="rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3 py-1.5 text-[11px] font-bold"
                    >
                      Open Full Notice
                    </Link>
                    <button
                      type="button"
                      onClick={dismissPushAlert}
                      className="rounded-lg p-1 text-[#6B5A60] hover:bg-[#FDE2E7]"
                      aria-label="Dismiss notification banner"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            }
            if (activeUrgentNotice) {
              return (
                <div className="no-print mb-4 rounded-2xl border border-[#8B1E3F]/30 bg-gradient-to-r from-[#FFF1F3] to-white px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-[#8B1E3F] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#6E142C] flex flex-wrap items-center gap-1.5">
                        <span className="uppercase tracking-wider rounded bg-[#8B1E3F] text-white px-1.5 py-0.5 text-[10px]">
                          URGENT PINNED
                        </span>
                        <span className="truncate">{activeUrgentNotice.subject}</span>
                        <span className="text-[11px] font-semibold text-[#5E4A51]">
                          • {activeUrgentNotice.sender_name}
                        </span>
                      </p>
                      <p className="text-xs text-[#1F171A] mt-0.5 line-clamp-2">
                        {activeUrgentNotice.message_preview}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={`/comms?notice=${activeUrgentNotice.id}`}
                      className="rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3 py-1.5 text-[11px] font-bold"
                    >
                      Inspect Notice
                    </Link>
                    <button
                      type="button"
                      onClick={() => setDismissedUrgentId(activeUrgentNotice.id)}
                      className="rounded-lg p-1 text-[#6B5A60] hover:bg-[#FDE2E7]"
                      aria-label="Dismiss urgent banner"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            }
            return null;
          })()}
          {children}
        </main>
      </div>

      <CommandSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      {session.role !== "media" && <AskAiDrawer open={aiOpen} onClose={() => setAiOpen(false)} />}
    </div>
  );
}
