"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import {
  BellRing,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { TeamAgreementsSection } from "@/components/TeamAgreementsSection";
import { TeamLeavesSection } from "@/components/TeamLeavesSection";
import { useVault } from "@/components/VaultProvider";
import { formatIstRelativeAndExact } from "@/lib/istTime";
import { TEAM_ROSTER } from "@/lib/rbac";
import { parseApiResponse } from "@/lib/safeFetch";
import {
  TaskPriority,
  TaskWorkflowStatus,
  TeamMember,
  TeamTask,
  VerticalType,
} from "@/types/vault";

const MEMBERS: TeamMember[] = [
  "Tarun Singh",
  "Krishna Lodhi",
  "Dinesh Suman",
  "Anirudh Singh",
  "Prince",
];

const WORKFLOW_STATUSES: Array<{ value: TaskWorkflowStatus; label: string; badge: string }> = [
  { value: "new", label: "New", badge: "bg-slate-100 text-slate-800" },
  { value: "shoot", label: "Shoot", badge: "bg-amber-100 text-amber-800" },
  { value: "editing", label: "Editing", badge: "bg-purple-100 text-purple-800" },
  { value: "review", label: "Review", badge: "bg-blue-100 text-blue-800" },
  { value: "delivered", label: "Delivered", badge: "bg-emerald-100 text-emerald-800" },
  { value: "paid", label: "Paid", badge: "bg-[#6E142C] text-white" },
];

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  urgent: "bg-rose-600 text-white",
  high: "bg-amber-500 text-white",
  normal: "bg-[#FFF1F3] text-[#6E142C] border border-[#FDE2E7]",
  low: "bg-slate-100 text-slate-600",
};

function TeamApprovalsInner() {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const leaveParam = searchParams.get("leave");

  const { data, session, permissions, loading, refreshData, notify } = useVault();
  const [activeTab, setActiveTab] = useState<"board" | "leaves" | "agreements">("board");
  const [memberFilter, setMemberFilter] = useState<"all" | TeamMember>("all");

  useEffect(() => {
    if (tabParam === "leaves") {
      setActiveTab("leaves");
    } else if (tabParam === "agreements") {
      setActiveTab("agreements");
    }
  }, [tabParam]);

  const pendingLeavesCount = useMemo(
    () => (data?.leave_requests || []).filter((l) => l.status === "pending").length,
    [data?.leave_requests]
  );
  const [statusFilter, setStatusFilter] = useState<"all" | TaskWorkflowStatus>("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [creatingTask, setCreatingTask] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    assignee: "Anirudh Singh" as TeamMember,
    vertical: "brandboost" as VerticalType | "internal",
    priority: "normal" as TaskPriority,
    status: "new" as TaskWorkflowStatus,
    needs_approval: true,
    due_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
  });

  const memberTaskStats = useMemo(() => {
    const tasks = data?.team_tasks || [];
    const map = new Map<string, { open: number; delivered: number }>();
    for (const m of MEMBERS) {
      map.set(m, { open: 0, delivered: 0 });
    }
    for (const t of tasks) {
      const curr = map.get(t.assignee) || { open: 0, delivered: 0 };
      if (t.status === "delivered" || t.status === "paid" || t.status === "done") {
        curr.delivered += 1;
      } else {
        curr.open += 1;
      }
      map.set(t.assignee, curr);
    }
    return map;
  }, [data]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreatingTask(true);
    try {
      const res = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const parsed = await parseApiResponse<{
        notifications?: { emailSent?: boolean; pushSent?: number };
      }>(res);
      if (!parsed.ok) {
        notify("Create Failed", parsed.error || "Could not assign task.", "error");
        return;
      }
      const notifInfo = parsed.data.notifications;
      const dispatchSummary = [
        notifInfo?.emailSent ? "Email sent" : null,
        notifInfo?.pushSent ? `${notifInfo.pushSent} push alert(s)` : null,
      ]
        .filter(Boolean)
        .join(" + ");
      setModalOpen(false);
      setForm({
        title: "",
        description: "",
        assignee: "Anirudh Singh",
        vertical: "brandboost",
        priority: "normal",
        status: "new",
        needs_approval: true,
        due_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      });
      notify(
        "Task Assigned",
        `Assigned to ${form.assignee}${dispatchSummary ? ` (${dispatchSummary})` : ""}`,
        "success",
        true
      );
      await refreshData();
    } finally {
      setCreatingTask(false);
    }
  }

  async function updateTask(payload: {
    id: string;
    status?: TeamTask["status"];
    workflow_action?: "accept" | "complete";
    approve?: boolean;
  }) {
    setUpdatingTaskId(payload.id);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(payload.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: payload.status,
          workflow_action: payload.workflow_action,
          approve: payload.approve,
        }),
      });
      const parsed = await parseApiResponse(res);
      if (parsed.ok) {
        const toastTitle = payload.approve
          ? "Deliverable Approved"
          : payload.workflow_action === "accept"
            ? "Task Accepted"
            : payload.workflow_action === "complete"
              ? "Marked Completed"
              : "Task Updated";
        notify(toastTitle, "Synced to timeline & audit log.", "success", true);
        await refreshData();
      } else {
        notify("Update Blocked", parsed.error || "Not authorized for this change.", "error");
      }
    } finally {
      setUpdatingTaskId(null);
    }
  }

  async function handleToggleAccess(memberId: string, enabled?: boolean, unlockOtp?: boolean) {
    const res = await fetch("/api/admin/access-control", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, enabled, unlockOtp }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("Access Update Failed", json.error || "Not permitted.", "error");
      return;
    }
    notify(
      unlockOtp ? "OTP Lockout Cleared" : enabled ? "Vault Access Enabled" : "Vault Access Disabled",
      "Permission state updated immediately.",
      "success",
      true
    );
    await refreshData();
  }

  const visibleRoster =
    session.role === "media"
      ? TEAM_ROSTER.filter((m) => m.name.toLowerCase() === session.name.toLowerCase())
      : TEAM_ROSTER;

  const filteredTasks = (data?.team_tasks || []).filter((t) => {
    if (memberFilter !== "all" && t.assignee !== memberFilter) return false;
    if (statusFilter !== "all" && t.status !== statusFilter) return false;
    return true;
  });

  const ownPayouts = (data?.payout_records || []).filter(
    (p) => p.member_name.toLowerCase() === session.name.toLowerCase()
  );

  return (
    <AppShell
      title="Team & Live Work Board"
      subtitle="5-member internal workspace • Workflow status: New → Shoot → Editing → Review → Delivered → Paid"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          {/* Team Roster Strip (Mobile Swipeable + Desktop Grid) */}
          <div className="flex md:grid md:grid-cols-5 gap-3 overflow-x-auto pb-2 snap-x snap-mandatory">
            {visibleRoster.map((member) => {
              const stats = memberTaskStats.get(member.name) || { open: 0, delivered: 0 };
              const accessState = data.settings.team_access_controls?.[member.id];
              const isEnabled = member.role === "super_admin" ? true : accessState?.enabled !== false;
              const isOtpLocked = Boolean(
                accessState?.otpLocked &&
                  (!accessState.lockedUntil || Date.parse(accessState.lockedUntil) > Date.now())
              );
              return (
                <div
                  key={member.id}
                  className="min-w-[245px] md:min-w-0 snap-start glass-card rounded-2xl p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-center gap-3">
                    <div className="relative h-14 w-12 rounded-xl overflow-hidden border border-[#FDE2E7] shrink-0 bg-white">
                      <Image
                        src={member.photo}
                        alt={member.name}
                        fill
                        sizes="48px"
                        className="object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#1F171A] truncate">{member.name}</p>
                      <p className="text-[10px] font-bold text-[#8B1E3F] truncate">
                        {member.designation}
                      </p>
                      <p className="text-[10px] text-[#6B5A60] truncate">{member.primaryEmail}</p>
                      <p className="text-[10px] font-semibold text-[#4A3B40] mt-0.5">
                        {stats.open} open • {stats.delivered} done
                      </p>
                    </div>
                  </div>

                  {session.role === "super_admin" && (
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-[#FFF1F3]">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isOtpLocked
                            ? "bg-rose-100 text-rose-800"
                            : isEnabled
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {isOtpLocked ? "OTP Locked" : isEnabled ? "Access ON" : "Access OFF"}
                      </span>
                      <div className="flex items-center gap-1">
                        {isOtpLocked && (
                          <button
                            type="button"
                            onClick={() => handleToggleAccess(member.id, undefined, true)}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-300 px-2 py-1 text-[10px] font-bold text-amber-900"
                          >
                            <Unlock className="h-3 w-3" />
                            Unlock
                          </button>
                        )}
                        {member.role !== "super_admin" && (
                          <button
                            type="button"
                            onClick={() => handleToggleAccess(member.id, !isEnabled, false)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold border ${
                              isEnabled
                                ? "bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100"
                                : "bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700"
                            }`}
                          >
                            {isEnabled ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                            {isEnabled ? "Turn OFF" : "Turn ON"}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Super Admin Status Alerts Banner */}
          {session.role === "super_admin" &&
            (data.team_tasks || []).some(
              (t) =>
                (t.completed_at && !t.approved_at) ||
                (t.accepted_at && t.status === "in_progress")
            ) && (
              <div className="rounded-2xl bg-gradient-to-r from-[#FFF1F3] to-white border border-[#F3C6D0] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#6E142C] flex items-center gap-1.5">
                    <BellRing className="h-4 w-4 text-[#8B1E3F]" />
                    Live Team Status Alerts
                  </p>
                  <span className="text-[10px] font-bold uppercase text-[#8B1E3F]">
                    Super Admin Feed
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {(data.team_tasks || [])
                    .filter(
                      (t) =>
                        (t.completed_at && !t.approved_at) ||
                        (t.accepted_at && t.status === "in_progress")
                    )
                    .slice(0, 6)
                    .map((t) => (
                      <div
                        key={`alert-${t.id}`}
                        className="rounded-xl bg-white border border-[#FDE2E7] px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1F171A] truncate">{t.title}</p>
                          <p className="text-[10px] text-[#5E4A51] truncate">
                            {t.completed_at
                              ? `Completed by ${t.assignee} • ${formatIstRelativeAndExact(t.completed_at)}`
                              : `Accepted by ${t.assignee} • ${formatIstRelativeAndExact(t.accepted_at!)}`}
                          </p>
                        </div>
                        {t.completed_at && !t.approved_at && (
                          <button
                            type="button"
                            disabled={updatingTaskId === t.id}
                            onClick={() => updateTask({ id: t.id, approve: true })}
                            className="shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[10px] font-bold disabled:opacity-50"
                          >
                            Approve
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            )}

          {/* Workspace Tabs: Work Board | Leaves & Approvals | Agreements */}
          <div className="flex flex-wrap items-center gap-2 border-b border-[#FDE2E7] pb-3">
            <button
              type="button"
              onClick={() => setActiveTab("board")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border transition-colors ${
                activeTab === "board"
                  ? "bg-[#8B1E3F] text-white border-[#8B1E3F] shadow-2xs"
                  : "bg-white text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Work Board ({filteredTasks.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("leaves")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border transition-colors ${
                activeTab === "leaves"
                  ? "bg-[#8B1E3F] text-white border-[#8B1E3F] shadow-2xs"
                  : "bg-white text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              <span>Leaves &amp; Approvals</span>
              {pendingLeavesCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                    activeTab === "leaves"
                      ? "bg-white text-[#8B1E3F]"
                      : "bg-[#8B1E3F] text-white"
                  }`}
                >
                  {pendingLeavesCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("agreements")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border transition-colors ${
                activeTab === "agreements"
                  ? "bg-[#8B1E3F] text-white border-[#8B1E3F] shadow-2xs"
                  : "bg-white text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Agreements</span>
            </button>
          </div>

          {activeTab === "leaves" ? (
            <TeamLeavesSection initialLeaveId={leaveParam} />
          ) : activeTab === "agreements" ? (
            <TeamAgreementsSection mode="member_dashboard" />
          ) : (
            <>
              {/* Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {session.role !== "media" && (
                <>
                  <button
                    onClick={() => setMemberFilter("all")}
                    className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-bold ${
                      memberFilter === "all"
                        ? "bg-[#8B1E3F] text-white"
                        : "bg-[#FFF1F3] text-[#6E142C]"
                    }`}
                  >
                    All Members
                  </button>
                  {MEMBERS.map((m) => (
                    <button
                      key={m}
                      onClick={() => setMemberFilter(m)}
                      className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-bold ${
                        memberFilter === m
                          ? "bg-[#8B1E3F] text-white"
                          : "bg-[#FFF1F3] text-[#6E142C]"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </>
              )}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | TaskWorkflowStatus)}
                className="min-h-[36px] rounded-xl border border-[#FDE2E7] bg-white px-3 py-1.5 text-xs font-bold text-[#6E142C]"
              >
                <option value="all">All Statuses</option>
                {WORKFLOW_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
                <option value="in_progress">In Progress</option>
                <option value="done">Done</option>
              </select>
            </div>

            {permissions.canAssignAnyTask && (
              <button
                onClick={() => setModalOpen(true)}
                className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
              >
                <Plus className="h-4 w-4" />
                Assign Work
              </button>
            )}
          </div>

          {/* Tasks Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTasks.length === 0 ? (
              <div className="md:col-span-2 lg:col-span-3 glass-card rounded-2xl p-8 text-center text-xs text-[#6B5A60]">
                No tasks found for this filter.
              </div>
            ) : (
              filteredTasks.map((task) => {
                const priority = task.priority || "normal";
                const statusInfo = WORKFLOW_STATUSES.find((s) => s.value === task.status);
                const isSelf = task.assignee.toLowerCase() === session.name.toLowerCase();
                const canUpdateStatus =
                  permissions.canOverrideTaskStatus ||
                  session.role === "manager" ||
                  (isSelf && task.status !== "paid");

                return (
                  <div
                    key={task.id}
                    className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#8B1E3F]">
                            {task.vertical}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${PRIORITY_COLORS[priority]}`}
                          >
                            {priority}
                          </span>
                        </div>
                        {statusInfo ? (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${statusInfo.badge}`}
                          >
                            {statusInfo.label}
                          </span>
                        ) : task.needs_approval && !task.approved_at ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#8B1E3F] text-white px-2.5 py-0.5 text-[10px] font-bold">
                            <ShieldCheck className="h-3 w-3" />
                            Needs Approval
                          </span>
                        ) : task.approved_at ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold">
                            <CheckCircle2 className="h-3 w-3" />
                            Approved
                          </span>
                        ) : null}
                      </div>

                      <h3 className="text-sm font-extrabold text-[#1F171A] mt-2.5">{task.title}</h3>
                      <p className="text-xs text-[#6B5A60] mt-1">{task.description}</p>
                    </div>

                    <div className="space-y-3 pt-2 border-t border-[#FFF1F3]">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#6E142C]">{task.assignee}</span>
                        <span className="text-[#6B5A60]">Due {task.due_date}</span>
                      </div>

                      <div className="space-y-0.5 text-[10px]">
                        <p className="text-[#8B1E3F] font-semibold">
                          Assigned: {formatIstRelativeAndExact(task.created_at)}
                        </p>
                        {task.accepted_at && (
                          <p className="text-amber-700 font-semibold flex items-center gap-1">
                            <Clock className="h-3 w-3 shrink-0" />
                            Accepted: {formatIstRelativeAndExact(task.accepted_at)}
                          </p>
                        )}
                        {task.completed_at && (
                          <p className="text-emerald-700 font-semibold flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            Completed: {formatIstRelativeAndExact(task.completed_at)}
                          </p>
                        )}
                        {task.approved_at && (
                          <p className="text-emerald-800 font-bold">
                            Approved by {task.approved_by || "Tarun Singh"}:{" "}
                            {formatIstRelativeAndExact(task.approved_at)}
                          </p>
                        )}
                      </div>

                      {/* Accept / Mark Completed / Status Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <select
                          disabled={!canUpdateStatus || updatingTaskId === task.id}
                          value={task.status}
                          onChange={(e) =>
                            updateTask({
                              id: task.id,
                              status: e.target.value as TeamTask["status"],
                            })
                          }
                          className="min-h-[38px] rounded-xl border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs font-bold disabled:opacity-60"
                        >
                          <option value="new">New</option>
                          <option value="in_progress">In Progress</option>
                          <option value="shoot">Shoot</option>
                          <option value="editing">Editing</option>
                          <option value="review">In Review</option>
                          <option value="delivered">Delivered / Completed</option>
                          {permissions.canOverrideTaskStatus && <option value="paid">Paid</option>}
                          {task.status === "todo" && <option value="todo">To Do</option>}
                          {task.status === "done" && <option value="done">Done</option>}
                        </select>

                        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                          {canUpdateStatus &&
                            !task.accepted_at &&
                            (task.status === "new" || task.status === "todo") && (
                              <button
                                type="button"
                                disabled={updatingTaskId === task.id}
                                onClick={() =>
                                  updateTask({ id: task.id, workflow_action: "accept" })
                                }
                                className="flex-1 sm:flex-initial min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-[#FFF1F3] border border-[#8B1E3F]/40 hover:bg-[#FDE2E7] text-[#6E142C] px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                              >
                                {updatingTaskId === task.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Check className="h-3.5 w-3.5 text-[#8B1E3F]" />
                                )}
                                Accept Task
                              </button>
                            )}

                          {canUpdateStatus &&
                            !task.completed_at &&
                            task.status !== "delivered" &&
                            task.status !== "done" &&
                            task.status !== "paid" && (
                              <button
                                type="button"
                                disabled={updatingTaskId === task.id}
                                onClick={() =>
                                  updateTask({ id: task.id, workflow_action: "complete" })
                                }
                                className="flex-1 sm:flex-initial min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                              >
                                {updatingTaskId === task.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                )}
                                Mark Completed
                              </button>
                            )}

                          {permissions.canOverrideTaskStatus &&
                            task.needs_approval &&
                            !task.approved_at && (
                              <button
                                type="button"
                                disabled={updatingTaskId === task.id}
                                onClick={() => updateTask({ id: task.id, approve: true })}
                                className="flex-1 sm:flex-initial min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                              >
                                Approve
                              </button>
                            )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Personal Payouts View (For Media / Any Member) */}
          <div className="glass-card rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <IndianRupee className="h-4 w-4 text-[#8B1E3F]" />
                <h2 className="text-sm font-extrabold text-[#6E142C]">
                  My Payouts &amp; Shoot Settlements ({session.name})
                </h2>
              </div>
              <span className="text-[11px] font-semibold text-[#6B5A60]">Read-only status</span>
            </div>
            {ownPayouts.length === 0 ? (
              <p className="text-xs text-[#6B5A60]">
                No payout entries recorded yet under your profile.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {ownPayouts.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-[#FDE2E7] bg-[#FFF8F9] p-3.5 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black text-[#6E142C]">
                        ₹{Number(p.amount).toLocaleString("en-IN")}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          p.status === "paid"
                            ? "bg-emerald-100 text-emerald-800"
                            : p.status === "approved"
                              ? "bg-blue-100 text-blue-800"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[#1F171A] capitalize">
                      {p.vertical} • {p.payout_type}
                    </p>
                    <p className="text-[11px] text-[#6B5A60]">{p.notes || "Team payout"}</p>
                    {p.utr_ref && (
                      <p className="text-[10px] font-mono text-emerald-700">UTR: {p.utr_ref}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
            </>
          )}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">Assign Team Work</h3>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Deliverable / Task Title
              </label>
              <input
                required
                placeholder="e.g. Shoot & Edit 5 Reels"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Task Brief &amp; Notes
              </label>
              <textarea
                rows={2}
                placeholder="Deliverable details..."
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Assign To
                </label>
                <select
                  value={form.assignee}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, assignee: e.target.value as TeamMember }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm"
                >
                  {MEMBERS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Vertical
                </label>
                <select
                  value={form.vertical}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      vertical: e.target.value as VerticalType | "internal",
                    }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm"
                >
                  <option value="brandboost">BrandBoost</option>
                  <option value="webcraft">WebCraft</option>
                  <option value="tapserve">TapServe</option>
                  <option value="internal">Internal</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Priority
                </label>
                <select
                  value={form.priority}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, priority: e.target.value as TaskPriority }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm"
                >
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="normal">Normal</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Due Date
                </label>
                <input
                  required
                  type="date"
                  value={form.due_date}
                  onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#4A3B40]">
              <input
                type="checkbox"
                checked={form.needs_approval}
                onChange={(e) => setForm((f) => ({ ...f, needs_approval: e.target.checked }))}
                className="accent-[#8B1E3F]"
              />
              Requires Super Admin Approval before completion
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={creatingTask}
                onClick={() => setModalOpen(false)}
                className="min-h-[38px] rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingTask}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
              >
                {creatingTask && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {creatingTask ? "Assigning & Notifying..." : "Assign Work"}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}

export default function TeamApprovalsPage() {
  return (
    <Suspense
      fallback={
        <AppShell title="Team & Live Work Board" subtitle="Loading team workspace...">
          <div className="glass-card rounded-2xl h-64 animate-pulse" />
        </AppShell>
      }
    >
      <TeamApprovalsInner />
    </Suspense>
  );
}
