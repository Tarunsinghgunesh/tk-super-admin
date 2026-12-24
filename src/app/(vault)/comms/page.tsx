"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Award,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  Filter,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  Megaphone,
  MessageCircle,
  Newspaper,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { exportCsvReport } from "@/lib/exportUtils";
import { formatIstRelativeAndExact } from "@/lib/istTime";
import { TEAM_ROSTER } from "@/lib/rbac";
import { parseApiResponse } from "@/lib/safeFetch";
import type {
  CommsAudience,
  CommsCategory,
  CommsChannel,
  CommsDeliveryStatus,
  CommsPriority,
  CommunicationLog,
  InboxMessage,
} from "@/types/vault";

type CommsTab = "outbox" | "composer" | "founder_mail";
type BroadcastCategory = "timetable" | "announcement" | "offer" | "news" | "update";

interface RecipientDraft {
  key: string;
  name: string;
  role?: string;
  email?: string;
  phone?: string;
}

interface FounderMailResponse {
  ok: boolean;
  mailbox: string;
  configured: boolean;
  resendReady: boolean;
  messages: InboxMessage[];
  webhookPath: string;
}

interface DispatchDeliveryResult {
  emailSentOk: boolean;
  emailError: string | null;
  pushSent: number;
  pushTargeted: number;
  waUrls: Array<{ name: string; phone: string; url: string }>;
  waText: string;
}

const CATEGORY_META: Record<
  CommsCategory,
  { label: string; badge: string }
> = {
  task: {
    label: "Task Alert",
    badge: "bg-indigo-50 text-indigo-800 border-indigo-200",
  },
  timetable: {
    label: "Timetable",
    badge: "bg-[#FFF1F3] text-[#8B1E3F] border-[#F3C6D0]",
  },
  announcement: {
    label: "Announcement",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
  },
  offer: {
    label: "Offer / Promo",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  news: {
    label: "News",
    badge: "bg-sky-50 text-sky-800 border-sky-200",
  },
  update: {
    label: "Update",
    badge: "bg-rose-50 text-[#6E142C] border-[#FDE2E7]",
  },
};

const PRIORITY_META: Record<
  CommsPriority,
  { label: string; badge: string; note: string }
> = {
  urgent: {
    label: "URGENT",
    badge: "bg-[#8B1E3F] text-white border-[#6E142C]",
    note: "Pinned + requireInteraction Push + Email",
  },
  high: {
    label: "HIGH",
    badge: "bg-amber-600 text-white border-amber-700",
    note: "Prominent alert banner + Email + Push",
  },
  normal: {
    label: "NORMAL",
    badge: "bg-[#FFF1F3] text-[#6E142C] border-[#F3C6D0]",
    note: "Standard quiet delivery",
  },
  low: {
    label: "LOW",
    badge: "bg-gray-100 text-gray-700 border-gray-200",
    note: "Logged notice without alert chime",
  },
};

const STATUS_META: Record<
  CommsDeliveryStatus,
  { label: string; badge: string }
> = {
  sent: {
    label: "Sent",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  opened_external: {
    label: "Opened External",
    badge: "bg-sky-50 text-sky-800 border-sky-200",
  },
  queued: {
    label: "Queued",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
  },
  failed: {
    label: "Failed",
    badge: "bg-red-50 text-red-700 border-red-200",
  },
};

function ChannelPill({ channel }: { channel: CommsChannel }) {
  const styles: Record<CommsChannel, string> = {
    email: "bg-[#FFF1F3] text-[#8B1E3F] border-[#F3C6D0]",
    whatsapp: "bg-emerald-50 text-emerald-800 border-emerald-200",
    push: "bg-amber-50 text-amber-800 border-amber-200",
    multi: "bg-[#8B1E3F] text-white border-[#6E142C]",
  };
  const labels: Record<CommsChannel, string> = {
    email: "Email",
    whatsapp: "WhatsApp",
    push: "Push",
    multi: "Multi-Channel",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${styles[channel]}`}
    >
      {channel === "email" && <Mail className="h-2.5 w-2.5" />}
      {channel === "whatsapp" && <MessageCircle className="h-2.5 w-2.5" />}
      {channel === "push" && <BellRing className="h-2.5 w-2.5" />}
      {channel === "multi" && <Sparkles className="h-2.5 w-2.5" />}
      {labels[channel]}
    </span>
  );
}

function CommsHubInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const noticeParam = searchParams.get("notice");
  const tabParam = searchParams.get("tab");

  const { data, session, notify, refreshData } = useVault();
  const isSuperAdmin = session.role === "super_admin";
  const canComposeBroadcast =
    session.role === "super_admin" ||
    session.role === "manager" ||
    session.role === "account_manager";

  const [activeTab, setActiveTab] = useState<CommsTab>("outbox");

  // Outbox state & filters
  const [outboxLogs, setOutboxLogs] = useState<CommunicationLog[]>([]);
  const [outboxLoading, setOutboxLoading] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [senderFilter, setSenderFilter] = useState("all");
  const [recipientFilter, setRecipientFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState<"all" | CommsChannel>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | CommsCategory>("all");
  const [priorityFilter, setPriorityFilter] = useState<"all" | CommsPriority>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | CommsDeliveryStatus>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<CommunicationLog | null>(null);

  // Composer state
  const [compCategory, setCompCategory] = useState<BroadcastCategory>("timetable");
  const [compPriority, setCompPriority] = useState<CommsPriority>("normal");
  const [compAudience, setCompAudience] = useState<CommsAudience>("internal_team");
  const [compSubject, setCompSubject] = useState("");
  const [compBody, setCompBody] = useState("");
  const [compValidUntil, setCompValidUntil] = useState("");
  const [compFounderSeal, setCompFounderSeal] = useState(true);
  const [compAttachPdf, setCompAttachPdf] = useState(true);
  const [compChannels, setCompChannels] = useState<Array<"email" | "push" | "whatsapp">>([
    "email",
    "push",
  ]);
  const [recipients, setRecipients] = useState<RecipientDraft[]>([]);
  const [customName, setCustomName] = useState("");
  const [customRole, setCustomRole] = useState("Client");
  const [customEmail, setCustomEmail] = useState("");
  const [customPhone, setCustomPhone] = useState("");
  const [clientPickId, setClientPickId] = useState("");
  const [compSubmitting, setCompSubmitting] = useState(false);
  const [compError, setCompError] = useState<string | null>(null);
  const [lastDispatch, setLastDispatch] = useState<{
    log: CommunicationLog;
    delivery: DispatchDeliveryResult;
  } | null>(null);

  // Founder Mail state
  const [founderMail, setFounderMail] = useState<FounderMailResponse | null>(null);
  const [founderMailLoading, setFounderMailLoading] = useState(false);
  const [selectedMail, setSelectedMail] = useState<InboxMessage | null>(null);
  const [mailNoteDraft, setMailNoteDraft] = useState("");
  const [mailSaving, setMailSaving] = useState(false);

  const loadOutbox = useCallback(async () => {
    setOutboxLoading(true);
    try {
      const res = await fetch("/api/comms/outbox", { cache: "no-store" });
      const parsed = await parseApiResponse<{ logs: CommunicationLog[] }>(res);
      if (parsed.ok) {
        setOutboxLogs(parsed.data.logs || []);
      }
    } catch {
      // fallback handled below via vault snapshot
    } finally {
      setOutboxLoading(false);
    }
  }, []);

  const loadFounderMail = useCallback(async () => {
    if (!isSuperAdmin) return;
    setFounderMailLoading(true);
    try {
      const res = await fetch("/api/comms/founder-mail", { cache: "no-store" });
      const parsed = await parseApiResponse<FounderMailResponse>(res);
      if (parsed.ok) {
        setFounderMail(parsed.data);
      }
    } finally {
      setFounderMailLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    loadOutbox();
  }, [loadOutbox]);

  useEffect(() => {
    if (tabParam === "composer" && canComposeBroadcast) {
      setActiveTab("composer");
    } else if (tabParam === "founder_mail" && isSuperAdmin) {
      setActiveTab("founder_mail");
    } else if (tabParam === "outbox") {
      setActiveTab("outbox");
    }
  }, [tabParam, canComposeBroadcast, isSuperAdmin]);

  useEffect(() => {
    if (activeTab === "founder_mail" && isSuperAdmin && !founderMail) {
      loadFounderMail();
    }
  }, [activeTab, isSuperAdmin, founderMail, loadFounderMail]);

  const effectiveLogs = useMemo(() => {
    if (outboxLogs.length > 0) return outboxLogs;
    return data?.communication_logs || [];
  }, [outboxLogs, data?.communication_logs]);

  // Deep-link from Push Notification click (?notice=<id>)
  useEffect(() => {
    if (!noticeParam || effectiveLogs.length === 0) return;
    const match = effectiveLogs.find((l) => l.id === noticeParam);
    if (match) {
      setActiveTab("outbox");
      setSelectedLog(match);
    }
  }, [noticeParam, effectiveLogs]);

  const distinctSenders = useMemo(() => {
    const names = new Set<string>();
    effectiveLogs.forEach((l) => {
      if (l.sender_name) names.add(l.sender_name);
    });
    return Array.from(names).sort();
  }, [effectiveLogs]);

  const clientContactOptions = useMemo(() => {
    const opts: Array<{
      id: string;
      label: string;
      name: string;
      role: string;
      email?: string;
      phone?: string;
    }> = [];
    (data?.webcraft_clients || []).forEach((c) => {
      opts.push({
        id: `wc-${c.id}`,
        label: `[WebCraft] ${c.client_name} (${c.business_name})`,
        name: c.client_name,
        role: `WebCraft • ${c.business_name}`,
        email: c.email || undefined,
        phone: c.phone || undefined,
      });
    });
    (data?.brandboost_clients || []).forEach((c) => {
      opts.push({
        id: `bb-${c.id}`,
        label: `[BrandBoost] ${c.client_name} (${c.business_name})`,
        name: c.client_name,
        role: `BrandBoost • ${c.business_name}`,
        email: c.email || undefined,
        phone: c.phone || undefined,
      });
    });
    (data?.properties || []).forEach((p) => {
      opts.push({
        id: `ts-${p.id}`,
        label: `[TapServe] ${p.name} (${p.city})`,
        name: p.name,
        role: `TapServe • ${p.city}`,
        email: p.contact_email || undefined,
        phone: p.contact_phone || undefined,
      });
    });
    return opts;
  }, [data?.webcraft_clients, data?.brandboost_clients, data?.properties]);

  const filteredLogs = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const list = effectiveLogs.filter((log) => {
      if (senderFilter !== "all" && log.sender_name !== senderFilter) return false;
      if (
        recipientFilter.trim() &&
        !log.recipient_summary.toLowerCase().includes(recipientFilter.trim().toLowerCase())
      ) {
        return false;
      }
      if (channelFilter !== "all" && log.channel !== channelFilter) return false;
      if (categoryFilter !== "all" && log.category !== categoryFilter) return false;
      if (priorityFilter !== "all" && log.priority !== priorityFilter) return false;
      if (statusFilter !== "all" && log.delivery_status !== statusFilter) return false;
      const day = log.created_at.slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      if (searchQ.trim()) {
        const q = searchQ.trim().toLowerCase();
        const hay = `${log.subject} ${log.full_message} ${log.sender_name} ${log.sender_email} ${log.recipient_summary} ${log.provider_ref || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Pin active urgent notices at top
    return [...list].sort((a, b) => {
      const aPinned =
        a.priority === "urgent" && (!a.valid_until || a.valid_until >= todayIso) ? 1 : 0;
      const bPinned =
        b.priority === "urgent" && (!b.valid_until || b.valid_until >= todayIso) ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      return b.created_at.localeCompare(a.created_at);
    });
  }, [
    effectiveLogs,
    senderFilter,
    recipientFilter,
    channelFilter,
    categoryFilter,
    priorityFilter,
    statusFilter,
    dateFrom,
    dateTo,
    searchQ,
  ]);

  const urgentPinnedCount = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return effectiveLogs.filter(
      (l) => l.priority === "urgent" && (!l.valid_until || l.valid_until >= todayIso)
    ).length;
  }, [effectiveLogs]);

  function clearFilters() {
    setSearchQ("");
    setSenderFilter("all");
    setRecipientFilter("");
    setChannelFilter("all");
    setCategoryFilter("all");
    setPriorityFilter("all");
    setStatusFilter("all");
    setDateFrom("");
    setDateTo("");
  }

  async function handleRetryOutbox(log: CommunicationLog) {
    setRetryingId(log.id);
    try {
      const res = await fetch("/api/comms/outbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: log.id }),
      });
      const parsed = await parseApiResponse<{
        log: CommunicationLog;
        retryResult: { emailSentOk: boolean; pushSent: number; emailError: string | null };
      }>(res);
      if (!parsed.ok) {
        notify("Retry Failed", parsed.error || "Could not re-dispatch item.", "error");
        return;
      }
      notify(
        "Outbox Re-Dispatched",
        `Email: ${parsed.data.retryResult.emailSentOk ? "Sent" : "Skipped/Failed"} • Push: ${parsed.data.retryResult.pushSent}`,
        parsed.data.log.delivery_status === "sent" ? "success" : "info",
        true
      );
      await loadOutbox();
      await refreshData();
      if (selectedLog?.id === log.id) {
        setSelectedLog(parsed.data.log);
      }
    } catch {
      notify("Network Error", "Could not reach /api/comms/outbox", "error");
    } finally {
      setRetryingId(null);
    }
  }

  async function handleExportCsv() {
    await exportCsvReport({
      filename: `TK-Comms-Outbox-${new Date().toISOString().slice(0, 10)}.csv`,
      headers: [
        "ID",
        "Created At (ISO)",
        "Sender Name",
        "Sender Role",
        "Sender Email",
        "Sender Session ID",
        "Recipients",
        "Channel",
        "Category",
        "Priority",
        "Audience",
        "Subject",
        "Delivery Status",
        "Attachment",
        "Founder Seal",
        "Valid Until",
        "Provider Ref",
      ],
      rows: filteredLogs.map((l) => [
        l.id,
        l.created_at,
        l.sender_name,
        l.sender_role,
        l.sender_email,
        l.sender_session_id,
        l.recipient_summary,
        l.channel,
        l.category,
        l.priority,
        l.audience,
        l.subject,
        l.delivery_status,
        l.attachment_filename || "",
        l.founder_seal ? l.founder_seal_meta?.seal_id || "Verified" : "No",
        l.valid_until || "",
        l.provider_ref || "",
      ]),
      audit: {
        vertical: "comms",
        scope: "Outbox Audit Log CSV Export",
        rowCount: filteredLogs.length,
      },
    });
    notify("CSV Exported", `${filteredLogs.length} outbox entries downloaded.`, "success");
  }

  async function handleExportJson() {
    const jsonText = JSON.stringify(filteredLogs, null, 2);
    const blob = new Blob([jsonText], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `TK-Comms-Outbox-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    fetch("/api/audit/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vertical: "comms",
        format: "csv",
        scope: "Outbox Audit Log JSON Export",
        row_count: filteredLogs.length,
      }),
    }).catch(() => undefined);
    notify("JSON Exported", `${filteredLogs.length} outbox entries downloaded.`, "success");
  }

  function toggleTeamRecipient(member: (typeof TEAM_ROSTER)[number]) {
    const key = `team-${member.id}`;
    setRecipients((prev) => {
      if (prev.some((r) => r.key === key)) {
        return prev.filter((r) => r.key !== key);
      }
      return [
        ...prev,
        {
          key,
          name: member.name,
          role: member.designation,
          email: member.primaryEmail,
          phone: member.phone,
        },
      ];
    });
  }

  function selectAllTeamMembers() {
    setRecipients((prev) => {
      const existingNonTeam = prev.filter((r) => !r.key.startsWith("team-"));
      const teamDrafts: RecipientDraft[] = TEAM_ROSTER.map((m) => ({
        key: `team-${m.id}`,
        name: m.name,
        role: m.designation,
        email: m.primaryEmail,
        phone: m.phone,
      }));
      return [...teamDrafts, ...existingNonTeam];
    });
  }

  function handleAddClientRecipient() {
    if (!clientPickId) return;
    const found = clientContactOptions.find((o) => o.id === clientPickId);
    if (!found) return;
    setRecipients((prev) => {
      if (prev.some((r) => r.key === found.id)) return prev;
      return [
        ...prev,
        {
          key: found.id,
          name: found.name,
          role: found.role,
          email: found.email,
          phone: found.phone,
        },
      ];
    });
    setClientPickId("");
  }

  function handleAddCustomRecipient() {
    if (!customName.trim()) {
      setCompError("Enter recipient name before adding.");
      return;
    }
    setCompError(null);
    setRecipients((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: customName.trim(),
        role: customRole.trim() || "Client",
        email: customEmail.trim() || undefined,
        phone: customPhone.trim() || undefined,
      },
    ]);
    setCustomName("");
    setCustomEmail("");
    setCustomPhone("");
  }

  function toggleCompChannel(ch: "email" | "push" | "whatsapp") {
    setCompChannels((prev) => {
      if (prev.includes(ch)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== ch);
      }
      return [...prev, ch];
    });
  }

  async function handleDispatchBroadcast(e: React.FormEvent) {
    e.preventDefault();
    setCompError(null);
    if (!compSubject.trim() || !compBody.trim()) {
      setCompError("Please enter both a subject headline and complete message body.");
      return;
    }
    if (recipients.length === 0) {
      setCompError("Select at least one team member or client recipient.");
      return;
    }

    setCompSubmitting(true);
    try {
      const res = await fetch("/api/comms/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: compCategory,
          priority: compPriority,
          audience: compAudience,
          subject: compSubject.trim(),
          full_message: compBody.trim(),
          valid_until: compValidUntil.trim() || null,
          founder_seal: compFounderSeal,
          attach_pdf: compAttachPdf,
          channels: compChannels,
          recipients: recipients.map((r) => ({
            name: r.name,
            role: r.role,
            email: r.email || null,
            phone: r.phone || null,
          })),
        }),
      });
      const parsed = await parseApiResponse<{
        log: CommunicationLog;
        delivery: DispatchDeliveryResult;
      }>(res);
      if (!parsed.ok) {
        setCompError(parsed.error || "Failed to dispatch communication.");
        return;
      }

      setLastDispatch(parsed.data);
      notify(
        `${CATEGORY_META[compCategory].label} Dispatched`,
        `Push: ${parsed.data.delivery.pushSent} • Email: ${parsed.data.delivery.emailSentOk ? "Sent" : "N/A"} • Logged to Outbox`,
        "success",
        true
      );
      await loadOutbox();
      await refreshData();
    } catch {
      setCompError("Network error dispatching broadcast.");
    } finally {
      setCompSubmitting(false);
    }
  }

  async function handleMarkFounderMailRead(msg: InboxMessage, markRead: boolean) {
    setMailSaving(true);
    try {
      const res = await fetch("/api/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: msg.id, is_read: markRead }),
      });
      const parsed = await parseApiResponse<{ message: InboxMessage }>(res);
      if (!parsed.ok) {
        notify("Update Failed", parsed.error || "Could not update message", "error");
        return;
      }
      await loadFounderMail();
      await refreshData();
      if (selectedMail?.id === msg.id) {
        setSelectedMail(parsed.data.message);
      }
    } finally {
      setMailSaving(false);
    }
  }

  async function handleSaveFounderMailNotes() {
    if (!selectedMail) return;
    setMailSaving(true);
    try {
      const res = await fetch("/api/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedMail.id,
          is_read: true,
          reply_notes: mailNoteDraft,
          status: "replied",
        }),
      });
      const parsed = await parseApiResponse<{ message: InboxMessage }>(res);
      if (!parsed.ok) {
        notify("Save Failed", parsed.error || "Could not save reply note", "error");
        return;
      }
      setSelectedMail(parsed.data.message);
      notify("Note Saved", "Founder Mail internal note saved.", "success");
      await loadFounderMail();
      await refreshData();
    } finally {
      setMailSaving(false);
    }
  }

  function closeNoticeDrawer() {
    setSelectedLog(null);
    if (noticeParam) {
      router.replace("/comms");
    }
  }

  return (
    <AppShell
      title="Comms, Outbox & Founder Mail"
      subtitle="Sender-to-recipient audit log, timetables, offers/updates with Founder Seal & founder@tkwebsolutions.in"
    >
      {/* Top Tabs + Summary Strip */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("outbox")}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold border transition-colors ${
              activeTab === "outbox"
                ? "bg-[#8B1E3F] text-white border-[#8B1E3F] shadow-sm"
                : "bg-white text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
            }`}
          >
            <Send className="h-3.5 w-3.5" />
            <span>Outbox & Audit ({effectiveLogs.length})</span>
          </button>

          {canComposeBroadcast && (
            <button
              type="button"
              onClick={() => setActiveTab("composer")}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold border transition-colors ${
                activeTab === "composer"
                  ? "bg-[#8B1E3F] text-white border-[#8B1E3F] shadow-sm"
                  : "bg-white text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
              }`}
            >
              <Megaphone className="h-3.5 w-3.5" />
              <span>Timetable, Offers & Updates</span>
            </button>
          )}

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab("founder_mail")}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold border transition-colors ${
                activeTab === "founder_mail"
                  ? "bg-[#8B1E3F] text-white border-[#8B1E3F] shadow-sm"
                  : "bg-white text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
              }`}
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>Founder Mail</span>
              {(founderMail?.messages || []).filter((m) => !m.is_read).length > 0 && (
                <span className="rounded-full bg-[#FDE2E7] text-[#8B1E3F] px-1.5 py-0.5 text-[10px] font-extrabold">
                  {(founderMail?.messages || []).filter((m) => !m.is_read).length}
                </span>
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-1 text-[11px] font-bold text-[#6E142C]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#8B1E3F]" />
            Scope:{" "}
            {session.role === "super_admin"
              ? "All Org Logs"
              : session.role === "media"
                ? "Assigned Task Alerts Only"
                : "Own + Operational Notices"}
          </span>
          {urgentPinnedCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#8B1E3F] text-white px-2.5 py-1 text-[11px] font-bold">
              <AlertTriangle className="h-3 w-3" />
              {urgentPinnedCount} Urgent Active
            </span>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: OUTBOX & AUDIT INSPECTOR                                   */}
      {/* ================================================================= */}
      {activeTab === "outbox" && (
        <div className="space-y-4">
          {/* Search + Action Bar */}
          <div className="rounded-2xl bg-white/95 border border-[#FDE2E7] p-3.5 sm:p-4 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center sm:justify-between">
              <div className="relative flex-1 min-w-0">
                <Search className="h-4 w-4 text-[#8B1E3F] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Search subject, message, sender, recipient, or ref..."
                  className="w-full rounded-xl border border-[#F3C6D0] bg-[#FFF1F3]/40 pl-9 pr-3 py-2 text-xs text-[#1F171A] placeholder:text-[#8E767E] focus:outline-none focus:border-[#8B1E3F]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowFilters((p) => !p)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                    showFilters
                      ? "bg-[#8B1E3F] text-white border-[#8B1E3F]"
                      : "bg-[#FFF1F3] text-[#6E142C] border-[#FDE2E7] hover:bg-[#FDE2E7]"
                  }`}
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span>Filters</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#FDE2E7] bg-white hover:bg-[#FFF1F3] px-3 py-2 text-xs font-bold text-[#6E142C]"
                >
                  <Download className="h-3.5 w-3.5 text-[#8B1E3F]" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#FDE2E7] bg-white hover:bg-[#FFF1F3] px-3 py-2 text-xs font-bold text-[#6E142C]"
                >
                  <FileJson className="h-3.5 w-3.5 text-[#8B1E3F]" />
                  <span>JSON</span>
                </button>
                <button
                  type="button"
                  onClick={loadOutbox}
                  disabled={outboxLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] hover:bg-[#FDE2E7] border border-[#FDE2E7] px-3 py-2 text-xs font-bold text-[#8B1E3F] disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${outboxLoading ? "animate-spin" : ""}`} />
                  <span>Sync</span>
                </button>
              </div>
            </div>

            {showFilters && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#FDE2E7]">
                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                    Sender
                  </label>
                  <select
                    value={senderFilter}
                    onChange={(e) => setSenderFilter(e.target.value)}
                    className="w-full rounded-xl border border-[#F3C6D0] bg-white px-2.5 py-2 text-xs text-[#1F171A]"
                  >
                    <option value="all">All Senders</option>
                    {distinctSenders.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                    Recipient Contains
                  </label>
                  <input
                    type="text"
                    value={recipientFilter}
                    onChange={(e) => setRecipientFilter(e.target.value)}
                    placeholder="Client / team member name"
                    className="w-full rounded-xl border border-[#F3C6D0] bg-white px-2.5 py-2 text-xs text-[#1F171A]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                    Channel
                  </label>
                  <select
                    value={channelFilter}
                    onChange={(e) => setChannelFilter(e.target.value as "all" | CommsChannel)}
                    className="w-full rounded-xl border border-[#F3C6D0] bg-white px-2.5 py-2 text-xs text-[#1F171A]"
                  >
                    <option value="all">All Channels</option>
                    <option value="email">Email</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="push">Push</option>
                    <option value="multi">Multi-Channel</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                    Category
                  </label>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value as "all" | CommsCategory)}
                    className="w-full rounded-xl border border-[#F3C6D0] bg-white px-2.5 py-2 text-xs text-[#1F171A]"
                  >
                    <option value="all">All Categories</option>
                    <option value="task">Task Alert</option>
                    <option value="timetable">Timetable</option>
                    <option value="announcement">Announcement</option>
                    <option value="offer">Offer</option>
                    <option value="news">News</option>
                    <option value="update">Update</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                    Priority
                  </label>
                  <select
                    value={priorityFilter}
                    onChange={(e) => setPriorityFilter(e.target.value as "all" | CommsPriority)}
                    className="w-full rounded-xl border border-[#F3C6D0] bg-white px-2.5 py-2 text-xs text-[#1F171A]"
                  >
                    <option value="all">All Priorities</option>
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="normal">Normal</option>
                    <option value="low">Low</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                    Delivery Status
                  </label>
                  <select
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as "all" | CommsDeliveryStatus)
                    }
                    className="w-full rounded-xl border border-[#F3C6D0] bg-white px-2.5 py-2 text-xs text-[#1F171A]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="sent">Sent</option>
                    <option value="opened_external">Opened External (WhatsApp)</option>
                    <option value="queued">Queued</option>
                    <option value="failed">Failed</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                    From Date
                  </label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="w-full rounded-xl border border-[#F3C6D0] bg-white px-2.5 py-2 text-xs text-[#1F171A]"
                  />
                </div>

                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                      To Date
                    </label>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="w-full rounded-xl border border-[#F3C6D0] bg-white px-2.5 py-2 text-xs text-[#1F171A]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="rounded-xl border border-[#FDE2E7] bg-[#FFF1F3] hover:bg-[#FDE2E7] px-3 py-2 text-xs font-bold text-[#8B1E3F] shrink-0"
                  >
                    Reset
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Outbox Feed (Responsive Cards on mobile + detailed list) */}
          {filteredLogs.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#FDE2E7] p-8 text-center">
              <Send className="h-8 w-8 text-[#8B1E3F]/50 mx-auto mb-2" />
              <p className="text-sm font-bold text-[#6E142C]">
                No communication dispatches match these filters
              </p>
              <p className="text-xs text-[#6B5A60] mt-1">
                Every Email, WhatsApp invoice/review link, Push alert, and Timetable/Offer broadcast will appear here with full sender attribution.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLogs.map((log) => {
                const cat = CATEGORY_META[log.category] || CATEGORY_META.update;
                const pri = PRIORITY_META[log.priority] || PRIORITY_META.normal;
                const st = STATUS_META[log.delivery_status] || STATUS_META.sent;
                const canRetry =
                  (log.delivery_status === "failed" || log.delivery_status === "queued") &&
                  log.channel !== "whatsapp";

                return (
                  <div
                    key={log.id}
                    className={`rounded-2xl border p-4 shadow-2xs transition-all bg-white ${
                      log.priority === "urgent"
                        ? "border-[#8B1E3F]/45 ring-1 ring-[#8B1E3F]/15 bg-gradient-to-r from-[#FFF1F3]/70 to-white"
                        : "border-[#FDE2E7]"
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${pri.badge}`}
                          >
                            {pri.label}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${cat.badge}`}
                          >
                            {cat.label}
                          </span>
                          <ChannelPill channel={log.channel} />
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.badge}`}
                          >
                            {st.label}
                          </span>
                          {log.founder_seal && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF1F3] border border-[#8B1E3F]/30 px-2 py-0.5 text-[10px] font-bold text-[#8B1E3F]">
                              <Award className="h-2.5 w-2.5" />
                              Founder Seal
                            </span>
                          )}
                          {log.attachment_filename && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-white border border-[#F3C6D0] px-2 py-0.5 text-[10px] font-semibold text-[#5E4A51]">
                              <Paperclip className="h-2.5 w-2.5" />
                              {log.attachment_filename}
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-extrabold text-[#1F171A] break-words">
                          {log.subject}
                        </h3>
                        <p className="text-xs text-[#5E4A51] line-clamp-2 break-words">
                          {log.message_preview}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-[#6B5A60]">
                          <span>
                            <strong className="text-[#6E142C]">From:</strong> {log.sender_name} (
                            {log.sender_email})
                          </span>
                          <span>
                            <strong className="text-[#6E142C]">To:</strong> {log.recipient_summary}
                          </span>
                          <span>
                            <strong className="text-[#6E142C]">Sent:</strong>{" "}
                            {formatIstRelativeAndExact(log.sent_at || log.created_at)}
                          </span>
                          {log.valid_until && (
                            <span>
                              <strong className="text-[#8B1E3F]">Valid Until:</strong>{" "}
                              {log.valid_until}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] hover:bg-[#FDE2E7] border border-[#F3C6D0] px-3 py-2 text-xs font-bold text-[#8B1E3F]"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>Full Notice</span>
                        </button>
                        {canRetry && (
                          <button
                            type="button"
                            onClick={() => handleRetryOutbox(log)}
                            disabled={retryingId === log.id}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3 py-2 text-xs font-bold disabled:opacity-60"
                          >
                            {retryingId === log.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                            <span>Retry</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: TIMETABLE, ANNOUNCEMENTS, OFFERS, NEWS & UPDATES HUB       */}
      {/* ================================================================= */}
      {activeTab === "composer" && canComposeBroadcast && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleDispatchBroadcast}
            className="lg:col-span-7 rounded-2xl bg-white border border-[#FDE2E7] p-4 sm:p-6 shadow-sm space-y-4"
          >
            <div>
              <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-2">
                1. Communication Type
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {(
                  [
                    { id: "timetable", label: "Timetable", icon: CalendarClock },
                    { id: "announcement", label: "Announcement", icon: Megaphone },
                    { id: "offer", label: "Offer / Deal", icon: Tag },
                    { id: "news", label: "News", icon: Newspaper },
                    { id: "update", label: "Update", icon: Sparkles },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = compCategory === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setCompCategory(item.id)}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors ${
                        active
                          ? "bg-[#8B1E3F] text-white border-[#8B1E3F]"
                          : "bg-[#FFF1F3]/60 text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1.5">
                  2. Priority & Alert Behavior
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(["urgent", "high", "normal", "low"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setCompPriority(p)}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-bold uppercase tracking-wider transition-colors ${
                        compPriority === p
                          ? PRIORITY_META[p].badge
                          : "bg-white text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-[#5E4A51] mt-1.5">
                  {PRIORITY_META[compPriority].note}
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1.5">
                    3. Audience Tag
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCompAudience("internal_team")}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-bold ${
                        compAudience === "internal_team"
                          ? "bg-[#8B1E3F] text-white border-[#8B1E3F]"
                          : "bg-white text-[#6E142C] border-[#FDE2E7]"
                      }`}
                    >
                      Internal Team
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompAudience("client_shareable")}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-bold ${
                        compAudience === "client_shareable"
                          ? "bg-[#8B1E3F] text-white border-[#8B1E3F]"
                          : "bg-white text-[#6E142C] border-[#FDE2E7]"
                      }`}
                    >
                      Client Shareable
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="comp-valid-until"
                    className="block text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1"
                  >
                    Valid Until / Expiry Date (Optional)
                  </label>
                  <input
                    id="comp-valid-until"
                    type="date"
                    value={compValidUntil}
                    onChange={(e) => setCompValidUntil(e.target.value)}
                    className="w-full rounded-xl border border-[#F3C6D0] bg-white px-3 py-2 text-xs text-[#1F171A]"
                  />
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="comp-subject"
                className="block text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1"
              >
                4. Subject / Headline *
              </label>
              <input
                id="comp-subject"
                type="text"
                value={compSubject}
                onChange={(e) => setCompSubject(e.target.value)}
                placeholder="e.g., Daily Shoot & Edit Timetable — Morning Shift / Festive WebCraft Offer"
                className="w-full rounded-xl border border-[#F3C6D0] bg-white px-3 py-2.5 text-sm font-medium text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
              />
            </div>

            <div>
              <label
                htmlFor="comp-body"
                className="block text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1"
              >
                5. Complete Timetable / Announcement / Offer Details *
              </label>
              <textarea
                id="comp-body"
                rows={6}
                value={compBody}
                onChange={(e) => setCompBody(e.target.value)}
                placeholder="Write the full schedule, bullet points, deliverables, offer terms, or update details..."
                className="w-full rounded-xl border border-[#F3C6D0] bg-white px-3 py-2.5 text-xs text-[#1F171A] leading-relaxed focus:outline-none focus:border-[#8B1E3F]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl bg-[#FFF1F3]/80 border border-[#FDE2E7] p-3.5">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compFounderSeal}
                  onChange={(e) => setCompFounderSeal(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#8B1E3F]"
                />
                <span className="text-xs text-[#1F171A]">
                  <strong className="block text-[#6E142C]">
                    Apply Official Founder Seal & Signature
                  </strong>
                  Stamps {session.name} + official verification badge on Email, PDF & Outbox card.
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compAttachPdf}
                  onChange={(e) => setCompAttachPdf(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#8B1E3F]"
                />
                <span className="text-xs text-[#1F171A]">
                  <strong className="block text-[#6E142C]">
                    Attach Branded PDF Summary
                  </strong>
                  Generates an A4 White + Pink + Maroon PDF attachment for Email dispatches.
                </span>
              </label>
            </div>

            <div>
              <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1.5">
                6. Delivery Channels
              </label>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: "email", label: "Send via Email (Resend)", icon: Mail },
                    { id: "push", label: "Push Notification", icon: BellRing },
                    { id: "whatsapp", label: "Prepare WhatsApp Link(s)", icon: MessageCircle },
                  ] as const
                ).map((ch) => {
                  const Icon = ch.icon;
                  const active = compChannels.includes(ch.id);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => toggleCompChannel(ch.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                        active
                          ? "bg-[#8B1E3F] text-white border-[#8B1E3F]"
                          : "bg-white text-[#6E142C] border-[#FDE2E7]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{ch.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {compError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700">
                {compError}
              </div>
            )}

            <button
              type="submit"
              disabled={compSubmitting}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 text-white px-4 py-3 text-sm font-bold shadow-md disabled:opacity-60"
            >
              {compSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>
                {compSubmitting
                  ? "Dispatching & Recording Outbox..."
                  : `Dispatch ${CATEGORY_META[compCategory].label} (${recipients.length} recipient${recipients.length === 1 ? "" : "s"})`}
              </span>
            </button>
          </form>

          {/* Right Column: Recipient Picker + Founder Seal Preview + Instant WhatsApp Launch */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl bg-white border border-[#FDE2E7] p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#6E142C] flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-[#8B1E3F]" />
                  <span>Select Team Recipients</span>
                </h3>
                <button
                  type="button"
                  onClick={selectAllTeamMembers}
                  className="text-[11px] font-bold text-[#8B1E3F] hover:underline"
                >
                  Select All 5 Members
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                {TEAM_ROSTER.map((member) => {
                  const selected = recipients.some((r) => r.key === `team-${member.id}`);
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => toggleTeamRecipient(member)}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left transition-colors ${
                        selected
                          ? "bg-[#FFF1F3] border-[#8B1E3F] text-[#6E142C]"
                          : "bg-white border-[#FDE2E7] text-[#1F171A] hover:bg-[#FFF1F3]/50"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{member.name}</p>
                        <p className="text-[10px] text-[#5E4A51] truncate">
                          {member.designation} • {member.primaryEmail}
                        </p>
                      </div>
                      {selected && (
                        <CheckCircle2 className="h-4 w-4 text-[#8B1E3F] shrink-0 ml-2" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Existing Client Picker */}
              <div className="pt-2 border-t border-[#FDE2E7] space-y-2">
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C]">
                  Add Existing Client (WebCraft / BrandBoost / TapServe)
                </label>
                <div className="flex gap-2">
                  <select
                    value={clientPickId}
                    onChange={(e) => setClientPickId(e.target.value)}
                    className="flex-1 min-w-0 rounded-xl border border-[#F3C6D0] bg-white px-2.5 py-2 text-xs text-[#1F171A]"
                  >
                    <option value="">Choose client contact...</option>
                    {clientContactOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddClientRecipient}
                    disabled={!clientPickId}
                    className="rounded-xl bg-[#8B1E3F] text-white px-3 py-2 text-xs font-bold disabled:opacity-50 shrink-0"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Custom Recipient */}
              <div className="pt-2 border-t border-[#FDE2E7] space-y-2">
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C]">
                  Add Custom Client / Lead Recipient
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Full Name *"
                    className="rounded-xl border border-[#F3C6D0] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={customRole}
                    onChange={(e) => setCustomRole(e.target.value)}
                    placeholder="Label (e.g. Hotel Lead)"
                    className="rounded-xl border border-[#F3C6D0] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="email"
                    value={customEmail}
                    onChange={(e) => setCustomEmail(e.target.value)}
                    placeholder="Email (optional)"
                    className="rounded-xl border border-[#F3C6D0] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={customPhone}
                    onChange={(e) => setCustomPhone(e.target.value)}
                    placeholder="WhatsApp 91..."
                    className="rounded-xl border border-[#F3C6D0] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddCustomRecipient}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#FFF1F3] hover:bg-[#FDE2E7] border border-[#F3C6D0] px-3 py-1.5 text-xs font-bold text-[#8B1E3F]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Custom Recipient</span>
                </button>
              </div>

              {/* Selected Recipients Chips */}
              {recipients.length > 0 && (
                <div className="pt-2 border-t border-[#FDE2E7]">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C]">
                      Selected ({recipients.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setRecipients([])}
                      className="text-[10px] font-bold text-[#8B1E3F] hover:underline"
                    >
                      Clear all
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recipients.map((r) => (
                      <span
                        key={r.key}
                        className="inline-flex items-center gap-1 rounded-full bg-[#FFF1F3] border border-[#F3C6D0] px-2.5 py-1 text-[11px] font-semibold text-[#6E142C]"
                      >
                        <span className="truncate max-w-[160px]">{r.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setRecipients((prev) => prev.filter((x) => x.key !== r.key))
                          }
                          className="text-[#8B1E3F] hover:text-[#6E142C]"
                          aria-label={`Remove ${r.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Founder Seal Preview */}
            {compFounderSeal && (
              <div className="rounded-2xl border border-[#8B1E3F]/30 bg-gradient-to-br from-[#FFF1F3] to-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#8B1E3F]">
                      Official Founder Seal Preview
                    </p>
                    <p className="text-sm font-extrabold text-[#1F171A] mt-0.5">
                      {data?.settings.founder_name || "Tarun Singh"}
                    </p>
                    <p className="text-[11px] text-[#5E4A51]">
                      Founder & Super Admin • {data?.settings.company_name || "TK Web Solutions"}
                    </p>
                    <p className="text-[10px] font-semibold text-[#8B1E3F] mt-1">
                      Digitally Sealed • Bharatpur, Rajasthan
                      {compValidUntil ? ` • Valid until ${compValidUntil}` : ""}
                    </p>
                  </div>
                  <div className="h-14 w-14 rounded-full border-2 border-[#8B1E3F] bg-white flex flex-col items-center justify-center shrink-0 text-[#8B1E3F]">
                    <Award className="h-5 w-5" />
                    <span className="text-[8px] font-extrabold uppercase tracking-tighter">
                      VERIFIED
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Instant WhatsApp Links & Delivery Confirmation */}
            {lastDispatch && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-emerald-900">
                      Dispatched & Logged in Outbox!
                    </p>
                    <p className="text-[11px] text-emerald-800 mt-0.5">
                      Push: {lastDispatch.delivery.pushSent}/{lastDispatch.delivery.pushTargeted} •{" "}
                      Email: {lastDispatch.delivery.emailSentOk ? "Sent" : lastDispatch.delivery.emailError || "Not requested"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLog(lastDispatch.log);
                      setActiveTab("outbox");
                    }}
                    className="rounded-lg bg-white border border-emerald-300 px-2.5 py-1 text-[11px] font-bold text-emerald-900"
                  >
                    Inspect Outbox
                  </button>
                </div>

                {lastDispatch.delivery.waUrls.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-900">
                      Tap to Launch WhatsApp Message(s):
                    </p>
                    {lastDispatch.delivery.waUrls.map((wa, idx) => (
                      <a
                        key={`${wa.phone}-${idx}`}
                        href={wa.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between rounded-xl bg-white border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100/60"
                      >
                        <span className="truncate">
                          WhatsApp {wa.name} ({wa.phone})
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}

                {lastDispatch.delivery.waText && (
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(lastDispatch.delivery.waText);
                      notify("Copied", "Formatted WhatsApp message copied to clipboard.", "success");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-emerald-300 px-3 py-1.5 text-[11px] font-bold text-emerald-900"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy Formatted Text</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: FOUNDER MAIL INBOX (founder@tkwebsolutions.in)             */}
      {/* ================================================================= */}
      {activeTab === "founder_mail" && isSuperAdmin && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-[#FDE2E7] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-[#1F171A] flex items-center gap-2">
                <MailOpen className="h-4 w-4 text-[#8B1E3F]" />
                <span>Founder Mail Inbox — founder@tkwebsolutions.in</span>
              </h2>
              <p className="text-xs text-[#5E4A51] mt-0.5">
                Live inbound emails routed exclusively to founder@tkwebsolutions.in via{" "}
                <code className="rounded bg-[#FFF1F3] px-1.5 py-0.5 text-[11px] text-[#8B1E3F]">
                  {founderMail?.webhookPath || "/api/webhooks/inbox"}
                </code>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span
                className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                  founderMail?.configured
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
                }`}
              >
                Webhook Secret: {founderMail?.configured ? "Configured" : "Not Configured"}
              </span>
              <span
                className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                  founderMail?.resendReady
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
                }`}
              >
                Resend Outbound: {founderMail?.resendReady ? "Ready" : "Missing Key"}
              </span>
              <button
                type="button"
                onClick={loadFounderMail}
                disabled={founderMailLoading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] hover:bg-[#FDE2E7] border border-[#F3C6D0] px-3 py-1.5 text-xs font-bold text-[#8B1E3F]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${founderMailLoading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {founderMailLoading ? (
            <div className="rounded-2xl bg-white border border-[#FDE2E7] p-8 text-center text-xs text-[#6B5A60]">
              <Loader2 className="h-5 w-5 animate-spin text-[#8B1E3F] mx-auto mb-2" />
              Loading founder@tkwebsolutions.in mailbox...
            </div>
          ) : (founderMail?.messages || []).length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#FDE2E7] p-6 sm:p-8 space-y-3">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] flex items-center justify-center shrink-0">
                  <Inbox className="h-5 w-5 text-[#8B1E3F]" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#6E142C]">
                    {founderMail?.configured
                      ? "Inbox is clean — zero messages received yet for founder@tkwebsolutions.in"
                      : "Inbound Webhook Ready for Configuration"}
                  </h3>
                  <p className="text-xs text-[#5E4A51] mt-1 leading-relaxed">
                    Founder Mail displays real live messages delivered to{" "}
                    <strong>founder@tkwebsolutions.in</strong> (zero placeholder or demo emails).
                    Forward Gmail / Resend Inbound / Apps Script payloads with header{" "}
                    <code className="bg-[#FFF1F3] px-1 rounded">x-webhook-secret</code> and body{" "}
                    <code className="bg-[#FFF1F3] px-1 rounded">
                      {`{ "channel": "gmail", "recipient_mailbox": "founder@tkwebsolutions.in", "sender_name": "...", "sender_handle": "...", "subject": "...", "body": "..." }`}
                    </code>{" "}
                    to <code className="bg-[#FFF1F3] px-1 rounded">POST /api/webhooks/inbox</code>.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-2.5">
                {founderMail?.messages.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedMail(m);
                      setMailNoteDraft(m.reply_notes || "");
                      if (!m.is_read) {
                        handleMarkFounderMailRead(m, true);
                      }
                    }}
                    className={`w-full text-left rounded-2xl border p-3.5 transition-colors ${
                      selectedMail?.id === m.id
                        ? "bg-[#FFF1F3] border-[#8B1E3F]"
                        : !m.is_read
                          ? "bg-white border-[#8B1E3F]/40"
                          : "bg-white border-[#FDE2E7]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#1F171A] truncate">
                        {m.sender_name}
                      </span>
                      {!m.is_read && (
                        <span className="rounded-full bg-[#8B1E3F] text-white px-2 py-0.5 text-[10px] font-bold">
                          NEW
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-bold text-[#6E142C] truncate mt-0.5">{m.subject}</p>
                    <p className="text-[11px] text-[#5E4A51] line-clamp-2 mt-0.5">{m.preview}</p>
                    <p className="text-[10px] text-[#6B5A60] mt-1.5">
                      {formatIstRelativeAndExact(m.created_at)}
                    </p>
                  </button>
                ))}
              </div>

              <div className="lg:col-span-7">
                {selectedMail ? (
                  <div className="rounded-2xl bg-white border border-[#FDE2E7] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#FDE2E7] pb-3">
                      <div className="min-w-0">
                        <h3 className="text-base font-extrabold text-[#1F171A]">
                          {selectedMail.subject}
                        </h3>
                        <p className="text-xs text-[#5E4A51] mt-0.5">
                          From: <strong>{selectedMail.sender_name}</strong> ({selectedMail.sender_handle})
                        </p>
                        <p className="text-[11px] text-[#6B5A60]">
                          Received: {formatIstRelativeAndExact(selectedMail.created_at)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={mailSaving}
                        onClick={() => handleMarkFounderMailRead(selectedMail, !selectedMail.is_read)}
                        className="rounded-xl border border-[#F3C6D0] bg-[#FFF1F3] px-3 py-1.5 text-xs font-bold text-[#8B1E3F]"
                      >
                        {selectedMail.is_read ? "Mark Unread" : "Mark Read"}
                      </button>
                    </div>

                    <div className="rounded-xl bg-[#FFF1F3]/40 border border-[#FDE2E7] p-4 text-xs text-[#1F171A] whitespace-pre-wrap leading-relaxed">
                      {selectedMail.body}
                    </div>

                    <div className="space-y-2">
                      <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C]">
                        Founder Reply / Follow-Up Notes
                      </label>
                      <textarea
                        rows={3}
                        value={mailNoteDraft}
                        onChange={(e) => setMailNoteDraft(e.target.value)}
                        placeholder="Record decision or reply reference..."
                        className="w-full rounded-xl border border-[#F3C6D0] px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={mailSaving}
                        onClick={handleSaveFounderMailNotes}
                        className="rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
                      >
                        {mailSaving ? "Saving..." : "Save Note & Mark Replied"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white border border-[#FDE2E7] p-8 text-center text-xs text-[#6B5A60]">
                    Select a Founder Mail item to read the full email thread and log follow-up notes.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* FULL MESSAGE & ATTRIBUTION DRAWER / MODAL (?notice=<id>)          */}
      {/* ================================================================= */}
      {selectedLog && (
        <div
          className="fixed inset-0 z-50 bg-[#1F171A]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={closeNoticeDrawer}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white border border-[#F3C6D0] shadow-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#FDE2E7] pb-3">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${PRIORITY_META[selectedLog.priority].badge}`}
                  >
                    {PRIORITY_META[selectedLog.priority].label}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${CATEGORY_META[selectedLog.category].badge}`}
                  >
                    {CATEGORY_META[selectedLog.category].label}
                  </span>
                  <ChannelPill channel={selectedLog.channel} />
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${STATUS_META[selectedLog.delivery_status].badge}`}
                  >
                    {STATUS_META[selectedLog.delivery_status].label}
                  </span>
                </div>
                <h2 className="text-base sm:text-lg font-extrabold text-[#1F171A] break-words">
                  {selectedLog.subject}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeNoticeDrawer}
                className="rounded-xl p-2 bg-[#FFF1F3] text-[#8B1E3F] hover:bg-[#FDE2E7] shrink-0"
                aria-label="Close detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Attribution Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl bg-[#FFF1F3]/60 border border-[#FDE2E7] p-3.5 text-xs">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#8B1E3F]">
                  Sender Attribution
                </p>
                <p className="font-bold text-[#1F171A] mt-0.5">
                  {selectedLog.sender_name} ({selectedLog.sender_role})
                </p>
                <p className="text-[11px] text-[#5E4A51]">{selectedLog.sender_email}</p>
                <p className="text-[10px] font-mono text-[#6B5A60] mt-0.5">
                  Session ID: {selectedLog.sender_session_id}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#8B1E3F]">
                  Timing & Audience
                </p>
                <p className="font-semibold text-[#1F171A] mt-0.5">
                  Dispatched: {formatIstRelativeAndExact(selectedLog.sent_at || selectedLog.created_at)}
                </p>
                <p className="text-[11px] text-[#5E4A51]">
                  Audience:{" "}
                  {selectedLog.audience === "client_shareable"
                    ? "Client Shareable"
                    : "Internal Team"}
                </p>
                {selectedLog.valid_until && (
                  <p className="text-[11px] font-bold text-[#8B1E3F]">
                    Valid Until: {selectedLog.valid_until}
                  </p>
                )}
              </div>
            </div>

            {/* Full Message Body */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C]">
                Complete Notice / Message Body
              </p>
              <div className="rounded-2xl border border-[#FDE2E7] bg-white p-4 text-xs sm:text-sm text-[#1F171A] whitespace-pre-wrap leading-relaxed break-words">
                {selectedLog.full_message}
              </div>
            </div>

            {/* Attachment & Provider Ref */}
            {(selectedLog.attachment_filename || selectedLog.provider_ref) && (
              <div className="flex flex-wrap gap-2 text-xs">
                {selectedLog.attachment_filename && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#F3C6D0] px-3 py-1.5 font-semibold text-[#6E142C]">
                    <Paperclip className="h-3.5 w-3.5 text-[#8B1E3F]" />
                    Attachment: {selectedLog.attachment_filename}
                  </span>
                )}
                {selectedLog.provider_ref && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#FDE2E7] px-3 py-1.5 font-mono text-[11px] text-[#5E4A51]">
                    Provider Ref: {selectedLog.provider_ref}
                  </span>
                )}
              </div>
            )}

            {/* Official Founder Seal Card */}
            {selectedLog.founder_seal && selectedLog.founder_seal_meta && (
              <div className="rounded-2xl border border-[#8B1E3F]/30 bg-gradient-to-r from-[#FFF1F3] to-white p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#8B1E3F]">
                    Official Founder Seal & Digital Verification
                  </p>
                  <p className="text-xs font-extrabold text-[#1F171A] mt-0.5">
                    {selectedLog.founder_seal_meta.signed_by} —{" "}
                    {selectedLog.founder_seal_meta.designation}
                  </p>
                  <p className="text-[11px] text-[#5E4A51]">
                    Seal ID: {selectedLog.founder_seal_meta.seal_id} • Issued{" "}
                    {formatIstRelativeAndExact(selectedLog.founder_seal_meta.signed_at)}
                  </p>
                </div>
                <Award className="h-8 w-8 text-[#8B1E3F] shrink-0" />
              </div>
            )}

            {/* Per-Recipient Delivery Status */}
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#6E142C]">
                Recipients & Per-Recipient Delivery Status ({selectedLog.recipients.length})
              </p>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {selectedLog.recipients.map((rec, idx) => (
                  <div
                    key={`${rec.name}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#1F171A] truncate">
                        {rec.name}
                        {rec.role ? (
                          <span className="font-normal text-[#6B5A60]"> • {rec.role}</span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-[#5E4A51] truncate">
                        {[rec.email, rec.phone].filter(Boolean).join(" | ") || "Push / In-app"}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        STATUS_META[rec.status]?.badge || STATUS_META.sent.badge
                      }`}
                    >
                      {STATUS_META[rec.status]?.label || rec.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#FDE2E7]">
              {selectedLog.channel !== "whatsapp" && (
                <button
                  type="button"
                  disabled={retryingId === selectedLog.id}
                  onClick={() => handleRetryOutbox(selectedLog)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
                >
                  {retryingId === selectedLog.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  <span>Re-Dispatch Email / Push</span>
                </button>
              )}
              <button
                type="button"
                onClick={closeNoticeDrawer}
                className="rounded-xl border border-[#FDE2E7] bg-[#FFF1F3] px-4 py-2 text-xs font-bold text-[#6E142C]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function CommsPage() {
  return (
    <Suspense
      fallback={
        <AppShell title="Comms, Outbox & Founder Mail" subtitle="Loading communications hub...">
          <div className="rounded-2xl bg-white border border-[#FDE2E7] p-8 text-center text-xs text-[#6B5A60]">
            Loading Comms & Outbox...
          </div>
        </AppShell>
      }
    >
      <CommsHubInner />
    </Suspense>
  );
}
