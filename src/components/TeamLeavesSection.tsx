"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Plus,
  ShieldAlert,
  UserCheck,
  X,
} from "lucide-react";
import { formatIstRelativeAndExact } from "@/lib/istTime";
import {
  computeLeaveDays,
  computeNoticeType,
  detectLeaveOverlaps,
  formatLeaveDateRange,
} from "@/lib/leaves";
import { TEAM_ROSTER } from "@/lib/rbac";
import { parseApiResponse } from "@/lib/safeFetch";
import type { LeaveRequest, LeaveStatus, LeaveType, TeamTask } from "@/types/vault";
import { useVault } from "./VaultProvider";

const LEAVE_TYPE_OPTIONS: Array<{ value: LeaveType; label: string; hint: string }> = [
  { value: "casual", label: "Casual Leave", hint: "Planned personal / family day off" },
  { value: "sick", label: "Sick Leave", hint: "Medical / fever / health rest" },
  { value: "emergency", label: "Emergency Leave", hint: "Urgent unavoidable situation" },
  { value: "half_day", label: "Half Day (0.5d)", hint: "Half shift availability" },
];

const STATUS_BADGE: Record<LeaveStatus, string> = {
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  approved: "bg-emerald-50 text-emerald-800 border-emerald-200",
  rejected: "bg-rose-50 text-rose-800 border-rose-200",
  cancelled: "bg-slate-100 text-slate-600 border-slate-200",
};

export function TeamLeavesSection({
  initialLeaveId = null,
}: {
  initialLeaveId?: string | null;
}) {
  const { data, session, refreshData, notify } = useVault();
  const isSuperAdmin = session.role === "super_admin";

  const leaves = useMemo(() => data?.leave_requests || [], [data?.leave_requests]);
  const tasks = useMemo(() => data?.team_tasks || [], [data?.team_tasks]);

  const [statusFilter, setStatusFilter] = useState<"all" | LeaveStatus>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const defaultTomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const [form, setForm] = useState({
    leave_type: "casual" as LeaveType,
    start_date: defaultTomorrow,
    end_date: defaultTomorrow,
    reason: "",
    handover_to: "",
    handover_notes: "",
  });

  // Super Admin per-card note draft + decision state
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [selectedLeave, setSelectedLeave] = useState<LeaveRequest | null>(null);

  useEffect(() => {
    if (!initialLeaveId || leaves.length === 0) return;
    const match = leaves.find((l) => l.id === initialLeaveId);
    if (match) setSelectedLeave(match);
  }, [initialLeaveId, leaves]);

  const computedDays = useMemo(
    () => computeLeaveDays(form.start_date, form.end_date, form.leave_type),
    [form.start_date, form.end_date, form.leave_type]
  );

  const liveNoticeType = useMemo(
    () => computeNoticeType(form.start_date),
    [form.start_date]
  );

  const liveOverlaps = useMemo(() => {
    if (!form.start_date || !form.end_date || computedDays <= 0) {
      return { overlappingLeaves: [], overlappingTasks: [] as Array<Pick<TeamTask, "id" | "title" | "due_date" | "vertical" | "status">> };
    }
    return detectLeaveOverlaps({
      memberEmail: session.email,
      memberName: session.name,
      startDate: form.start_date,
      endDate: form.end_date,
      existingLeaves: leaves,
      teamTasks: tasks,
    });
  }, [form.start_date, form.end_date, computedDays, session.email, session.name, leaves, tasks]);

  const pendingApprovals = useMemo(
    () => leaves.filter((l) => l.status === "pending"),
    [leaves]
  );

  const filteredLeaves = useMemo(() => {
    if (statusFilter === "all") return leaves;
    return leaves.filter((l) => l.status === statusFilter);
  }, [leaves, statusFilter]);

  async function handleSubmitLeave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (computedDays <= 0) {
      setFormError("End date must be on or after the Start date.");
      return;
    }
    if (form.leave_type === "half_day" && form.start_date !== form.end_date) {
      setFormError("Half-Day leave requires Start Date and End Date to match.");
      return;
    }
    if (form.reason.trim().length < 5) {
      setFormError("Please provide a clear reason (leave ka karan, min 5 characters).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leave_type: form.leave_type,
          start_date: form.start_date,
          end_date: form.end_date,
          reason: form.reason.trim(),
          handover_to: form.handover_to.trim() || null,
          handover_notes: form.handover_notes.trim() || null,
        }),
      });
      const parsed = await parseApiResponse<{
        leave: LeaveRequest;
        notifications?: { emailSent?: boolean; push?: { sent?: number } };
      }>(res);
      if (!parsed.ok) {
        setFormError(parsed.error || "Could not submit leave request.");
        return;
      }
      setFormOpen(false);
      setForm({
        leave_type: "casual",
        start_date: defaultTomorrow,
        end_date: defaultTomorrow,
        reason: "",
        handover_to: "",
        handover_notes: "",
      });
      notify(
        "Leave Request Submitted",
        `Sent to Super Admin (${parsed.data.notifications?.emailSent ? "Email + " : ""}${parsed.data.notifications?.push?.sent || 0} Push).`,
        "success",
        true
      );
      await refreshData();
    } catch {
      setFormError("Network error submitting leave request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLeaveDecision(
    lv: LeaveRequest,
    action: "approve" | "reject" | "cancel"
  ) {
    const note = (decisionNotes[lv.id] || "").trim();
    if (action === "reject" && note.length < 3) {
      notify(
        "Rejection Note Required",
        "Enter an approver reason before rejecting this leave request.",
        "error"
      );
      return;
    }
    setDecidingId(lv.id);
    try {
      const res = await fetch(`/api/leaves/${lv.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          approver_note: note || null,
        }),
      });
      const parsed = await parseApiResponse<{ leave: LeaveRequest }>(res);
      if (!parsed.ok) {
        notify("Action Failed", parsed.error || "Could not update leave status.", "error");
        return;
      }
      notify(
        `Leave ${action === "approve" ? "Approved" : action === "reject" ? "Rejected" : "Cancelled"}`,
        `${lv.member_name} (${formatLeaveDateRange(lv.start_date, lv.end_date)}) updated.`,
        "success",
        true
      );
      if (selectedLeave?.id === lv.id) {
        setSelectedLeave(parsed.data.leave);
      }
      await refreshData();
    } catch {
      notify("Network Error", "Could not reach /api/leaves API.", "error");
    } finally {
      setDecidingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header + Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-white border border-[#FDE2E7] p-4 shadow-2xs">
        <div>
          <h2 className="text-sm sm:text-base font-extrabold text-[#1F171A] flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-[#8B1E3F]" />
            <span>Team Leaves, Handover &amp; Approvals</span>
          </h2>
          <p className="text-xs text-[#5E4A51] mt-0.5">
            {isSuperAdmin
              ? `Super Admin Approval Queue (${pendingApprovals.length} pending) • Overlap & Same-Day alerts enabled`
              : "Submit advance or emergency leave with clear reason (karan) & handover details"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setFormOpen(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2.5 text-xs font-bold shadow-md shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Request Leave</span>
        </button>
      </div>

      {/* Super Admin Pending Approvals Queue */}
      {isSuperAdmin && pendingApprovals.length > 0 && (
        <div className="rounded-2xl border border-[#8B1E3F]/30 bg-gradient-to-r from-[#FFF1F3] to-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#6E142C] flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-[#8B1E3F]" />
              <span>Pending Leave Approvals ({pendingApprovals.length})</span>
            </p>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {pendingApprovals.map((lv) => {
              const overlapTasks = tasks.filter(
                (t) =>
                  t.assignee.toLowerCase() === lv.member_name.toLowerCase() &&
                  t.status !== "delivered" &&
                  t.status !== "paid" &&
                  t.status !== "done" &&
                  t.due_date >= lv.start_date &&
                  t.due_date <= lv.end_date
              );
              return (
                <div
                  key={`pend-${lv.id}`}
                  className="rounded-2xl bg-white border border-[#F3C6D0] p-4 space-y-2.5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[#1F171A]">{lv.member_name}</p>
                      <p className="text-xs font-bold text-[#8B1E3F]">
                        {formatLeaveDateRange(lv.start_date, lv.end_date)} • {lv.total_days} day
                        {lv.total_days === 1 ? "" : "s"} ({lv.leave_type.replace("_", " ")})
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${
                        lv.notice_type === "same_day_uninformed"
                          ? "bg-[#8B1E3F] text-white border-[#6E142C]"
                          : "bg-[#FFF1F3] text-[#6E142C] border-[#F3C6D0]"
                      }`}
                    >
                      {lv.notice_type === "same_day_uninformed"
                        ? "SAME-DAY / UNINFORMED"
                        : "ADVANCE NOTICE"}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#FFF1F3]/60 border border-[#FDE2E7] p-2.5 text-xs text-[#1F171A]">
                    <strong className="text-[#6E142C]">Reason:</strong> {lv.reason}
                    {(lv.handover_to || lv.handover_notes) && (
                      <p className="text-[11px] text-[#5E4A51] mt-1">
                        <strong className="text-[#6E142C]">Handover:</strong>{" "}
                        {lv.handover_to || "Team"}
                        {lv.handover_notes ? ` — ${lv.handover_notes}` : ""}
                      </p>
                    )}
                  </div>

                  {overlapTasks.length > 0 && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                      Warning: {overlapTasks.length} active task(s) due during this leave window (e.g.{" "}
                      {overlapTasks[0].title} on {overlapTasks[0].due_date}).
                    </div>
                  )}

                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={decisionNotes[lv.id] || ""}
                      onChange={(e) =>
                        setDecisionNotes((prev) => ({ ...prev, [lv.id]: e.target.value }))
                      }
                      placeholder="Approver note (optional for approve, required for reject)..."
                      className="w-full rounded-xl border border-[#F3C6D0] px-3 py-2 text-xs text-[#1F171A]"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={decidingId === lv.id}
                        onClick={() => handleLeaveDecision(lv, "approve")}
                        className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                      >
                        {decidingId === lv.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        <span>Approve Leave</span>
                      </button>
                      <button
                        type="button"
                        disabled={decidingId === lv.id}
                        onClick={() => handleLeaveDecision(lv, "reject")}
                        className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Status Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(["all", "pending", "approved", "rejected", "cancelled"] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-bold capitalize border transition-colors ${
              statusFilter === st
                ? "bg-[#8B1E3F] text-white border-[#8B1E3F]"
                : "bg-white text-[#6E142C] border-[#FDE2E7] hover:bg-[#FFF1F3]"
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {/* Leave History & Approval Cards */}
      {filteredLeaves.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#FDE2E7] p-8 text-center">
          <CalendarDays className="h-8 w-8 text-[#8B1E3F]/45 mx-auto mb-2" />
          <p className="text-sm font-bold text-[#6E142C]">No leave records in this view</p>
          <p className="text-xs text-[#6B5A60] mt-1">
            Click &ldquo;Request Leave&rdquo; to submit dates, reason, and handover instructions.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredLeaves.map((lv) => {
            const canCancel =
              lv.status === "pending" &&
              (isSuperAdmin ||
                lv.member_email.toLowerCase() === session.email.toLowerCase() ||
                lv.member_name.toLowerCase() === session.name.toLowerCase());

            return (
              <div
                key={lv.id}
                className="rounded-2xl bg-white border border-[#FDE2E7] p-4 shadow-2xs flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${STATUS_BADGE[lv.status]}`}
                        >
                          {lv.status}
                        </span>
                        <span className="rounded-full bg-[#FFF1F3] border border-[#F3C6D0] px-2 py-0.5 text-[10px] font-bold text-[#8B1E3F] uppercase">
                          {lv.leave_type.replace("_", " ")} • {lv.total_days}d
                        </span>
                        {lv.notice_type === "same_day_uninformed" && (
                          <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            Same-Day
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-extrabold text-[#1F171A] mt-1.5">
                        {lv.member_name} — {formatLeaveDateRange(lv.start_date, lv.end_date)}
                      </h3>
                    </div>
                  </div>

                  <p className="text-xs text-[#1F171A] line-clamp-2 break-words">
                    <strong className="text-[#6E142C]">Reason:</strong> {lv.reason}
                  </p>

                  {(lv.handover_to || lv.handover_notes) && (
                    <p className="text-[11px] text-[#5E4A51] truncate">
                      <strong className="text-[#6E142C]">Handover:</strong>{" "}
                      {lv.handover_to || "Backup team"}
                      {lv.handover_notes ? ` • ${lv.handover_notes}` : ""}
                    </p>
                  )}

                  {lv.approver_note && (
                    <p className="text-[11px] rounded-xl bg-[#FFF1F3]/70 border border-[#FDE2E7] px-2.5 py-1.5 text-[#6E142C]">
                      <strong>Approver Note:</strong> {lv.approver_note}
                    </p>
                  )}

                  <p className="text-[10px] text-[#6B5A60] flex items-center gap-1">
                    <Clock className="h-3 w-3 text-[#8B1E3F]" />
                    Submitted {formatIstRelativeAndExact(lv.created_at)}
                    {lv.decided_by ? ` • Decided by ${lv.decided_by}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#FFF1F3]">
                  <button
                    type="button"
                    onClick={() => setSelectedLeave(lv)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] hover:bg-[#FDE2E7] border border-[#F3C6D0] px-3 py-1.5 text-xs font-bold text-[#8B1E3F]"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Open Detail Drawer</span>
                  </button>

                  {canCancel && (
                    <button
                      type="button"
                      disabled={decidingId === lv.id}
                      onClick={() => handleLeaveDecision(lv, "cancel")}
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel Request
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Request Leave Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#1F171A]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setFormOpen(false)}
        >
          <form
            onSubmit={handleSubmitLeave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-white border border-[#F3C6D0] p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[#1F171A]">Request Leave</h3>
                <p className="text-xs text-[#5E4A51]">
                  Submitting as <strong>{session.name}</strong> ({session.designation})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-xl p-1.5 bg-[#FFF1F3] text-[#8B1E3F]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1.5">
                Leave Type *
              </label>
              <div className="grid grid-cols-2 gap-2">
                {LEAVE_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        leave_type: opt.value,
                        end_date: opt.value === "half_day" ? f.start_date : f.end_date,
                      }))
                    }
                    className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                      form.leave_type === opt.value
                        ? "bg-[#8B1E3F] text-white border-[#8B1E3F]"
                        : "bg-white text-[#1F171A] border-[#FDE2E7] hover:bg-[#FFF1F3]"
                    }`}
                  >
                    <p className="text-xs font-bold">{opt.label}</p>
                    <p
                      className={`text-[10px] ${
                        form.leave_type === opt.value ? "text-[#FDE2E7]" : "text-[#6B5A60]"
                      }`}
                    >
                      {opt.hint}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                  Start Date *
                </label>
                <input
                  type="date"
                  required
                  value={form.start_date}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setForm((f) => ({
                      ...f,
                      start_date: nextStart,
                      end_date:
                        f.leave_type === "half_day" || f.end_date < nextStart
                          ? nextStart
                          : f.end_date,
                    }));
                  }}
                  className="w-full rounded-xl border border-[#F3C6D0] px-3 py-2 text-xs text-[#1F171A]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                  End Date *
                </label>
                <input
                  type="date"
                  required
                  min={form.start_date}
                  disabled={form.leave_type === "half_day"}
                  value={form.end_date}
                  onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))}
                  className="w-full rounded-xl border border-[#F3C6D0] px-3 py-2 text-xs text-[#1F171A] disabled:bg-slate-50"
                />
              </div>
            </div>

            {/* Duration + Same-Day / Overlap Indicators */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#FFF1F3] border border-[#F3C6D0] px-3 py-1 text-xs font-extrabold text-[#6E142C]">
                Duration: {computedDays > 0 ? `${computedDays} day${computedDays === 1 ? "" : "s"}` : "Invalid range"}
              </span>
              {liveNoticeType === "same_day_uninformed" ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-[11px] font-bold text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                  Same-Day / Uninformed Flagged
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Advance Notice
                </span>
              )}
            </div>

            {(liveOverlaps.overlappingLeaves.length > 0 ||
              liveOverlaps.overlappingTasks.length > 0) && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
                <p className="font-extrabold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  Overlap Warning Detected
                </p>
                {liveOverlaps.overlappingLeaves.length > 0 && (
                  <p>
                    • Existing leave overlap:{" "}
                    {liveOverlaps.overlappingLeaves
                      .map((l) => `${l.start_date} to ${l.end_date} (${l.status})`)
                      .join(", ")}
                  </p>
                )}
                {liveOverlaps.overlappingTasks.length > 0 && (
                  <p>
                    • {liveOverlaps.overlappingTasks.length} active task(s) due in these dates:{" "}
                    {liveOverlaps.overlappingTasks
                      .slice(0, 3)
                      .map((t) => `${t.title} (${t.due_date})`)
                      .join(", ")}. Please assign handover below.
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                Leave Reason / Karan (Required) *
              </label>
              <textarea
                required
                rows={3}
                value={form.reason}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="Explain exact reason for leave (e.g., Family function in Bharatpur / Medical checkup / Urgent travel)..."
                className="w-full rounded-xl border border-[#F3C6D0] px-3 py-2 text-xs text-[#1F171A]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                  Handover To (Optional)
                </label>
                <select
                  value={form.handover_to}
                  onChange={(e) => setForm((f) => ({ ...f, handover_to: e.target.value }))}
                  className="w-full rounded-xl border border-[#F3C6D0] bg-white px-3 py-2 text-xs text-[#1F171A]"
                >
                  <option value="">No backup assigned</option>
                  {TEAM_ROSTER.filter(
                    (m) => m.name.toLowerCase() !== session.name.toLowerCase()
                  ).map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name} ({m.designation})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C] mb-1">
                  Handover Shoots / Tasks Note
                </label>
                <input
                  type="text"
                  value={form.handover_notes}
                  onChange={(e) => setForm((f) => ({ ...f, handover_notes: e.target.value }))}
                  placeholder="Pending shoot / edit status..."
                  className="w-full rounded-xl border border-[#F3C6D0] px-3 py-2 text-xs text-[#1F171A]"
                />
              </div>
            </div>

            {formError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                {formError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setFormOpen(false)}
                className="min-h-[38px] rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-5 py-2 text-xs font-bold disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UserCheck className="h-3.5 w-3.5" />
                )}
                <span>{submitting ? "Submitting & Notifying..." : "Submit Leave Request"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Leave Detail Drawer / Modal (?leave=<id>) */}
      {selectedLeave && (
        <div
          className="fixed inset-0 z-50 bg-[#1F171A]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setSelectedLeave(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white border border-[#F3C6D0] p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#FDE2E7] pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${STATUS_BADGE[selectedLeave.status]}`}
                  >
                    {selectedLeave.status}
                  </span>
                  <span className="rounded-full bg-[#FFF1F3] border border-[#F3C6D0] px-2.5 py-0.5 text-[10px] font-bold text-[#8B1E3F] uppercase">
                    {selectedLeave.leave_type.replace("_", " ")} • {selectedLeave.total_days}d
                  </span>
                  <span className="rounded-full bg-white border border-[#FDE2E7] px-2.5 py-0.5 text-[10px] font-bold text-[#5E4A51]">
                    {selectedLeave.notice_type === "same_day_uninformed"
                      ? "Same-Day / Uninformed"
                      : "Advance Notice"}
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-extrabold text-[#1F171A] mt-2">
                  {selectedLeave.member_name} —{" "}
                  {formatLeaveDateRange(selectedLeave.start_date, selectedLeave.end_date)}
                </h3>
                <p className="text-[11px] text-[#6B5A60]">{selectedLeave.member_email}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLeave(null)}
                className="rounded-xl p-1.5 bg-[#FFF1F3] text-[#8B1E3F]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#FFF1F3]/60 border border-[#FDE2E7] p-3.5 text-xs">
              <div>
                <p className="text-[10px] font-extrabold uppercase text-[#8B1E3F]">From Date</p>
                <p className="font-bold text-[#1F171A] mt-0.5">{selectedLeave.start_date}</p>
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase text-[#8B1E3F]">To Date</p>
                <p className="font-bold text-[#1F171A] mt-0.5">{selectedLeave.end_date}</p>
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase text-[#8B1E3F]">Submitted</p>
                <p className="text-[#5E4A51] mt-0.5">
                  {formatIstRelativeAndExact(selectedLeave.created_at)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase text-[#8B1E3F]">Decision</p>
                <p className="text-[#5E4A51] mt-0.5">
                  {selectedLeave.decided_by
                    ? `${selectedLeave.decided_by} (${selectedLeave.decided_at ? formatIstRelativeAndExact(selectedLeave.decided_at) : ""})`
                    : "Pending Super Admin Review"}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C]">
                Reason Submitted (Karan)
              </p>
              <div className="rounded-2xl border border-[#FDE2E7] p-3.5 text-xs sm:text-sm text-[#1F171A] whitespace-pre-wrap">
                {selectedLeave.reason}
              </div>
            </div>

            {(selectedLeave.handover_to || selectedLeave.handover_notes) && (
              <div className="rounded-2xl bg-[#FFF1F3]/50 border border-[#FDE2E7] p-3.5 text-xs space-y-1">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#6E142C]">
                  Work Handover Plan
                </p>
                <p className="font-bold text-[#1F171A]">
                  Backup Member: {selectedLeave.handover_to || "Not specified"}
                </p>
                {selectedLeave.handover_notes && (
                  <p className="text-[#5E4A51]">{selectedLeave.handover_notes}</p>
                )}
              </div>
            )}

            {selectedLeave.approver_note && (
              <div className="rounded-2xl border border-[#8B1E3F]/30 bg-[#FFF1F3] p-3.5 text-xs">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#8B1E3F]">
                  Approver Note ({selectedLeave.decided_by || "Super Admin"})
                </p>
                <p className="text-[#1F171A] mt-1">{selectedLeave.approver_note}</p>
              </div>
            )}

            {isSuperAdmin && selectedLeave.status === "pending" && (
              <div className="space-y-2.5 pt-2 border-t border-[#FDE2E7]">
                <input
                  type="text"
                  value={decisionNotes[selectedLeave.id] || ""}
                  onChange={(e) =>
                    setDecisionNotes((prev) => ({ ...prev, [selectedLeave.id]: e.target.value }))
                  }
                  placeholder="Approver note (optional for approve, required for reject)..."
                  className="w-full rounded-xl border border-[#F3C6D0] px-3 py-2 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={decidingId === selectedLeave.id}
                    onClick={() => handleLeaveDecision(selectedLeave, "approve")}
                    className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-bold"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    disabled={decidingId === selectedLeave.id}
                    onClick={() => handleLeaveDecision(selectedLeave, "reject")}
                    className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
