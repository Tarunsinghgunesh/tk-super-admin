"use client";

import React, { useState } from "react";
import { CheckCircle2, Plus, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { formatIstRelativeAndExact } from "@/lib/istTime";
import { TeamMember, TeamTask, VerticalType } from "@/types/vault";

const MEMBERS: TeamMember[] = ["Tarun Singh", "Anirudh Singh", "Krishna Lodhi"];

export default function TeamApprovalsPage() {
  const { data, loading, refreshData, notify } = useVault();
  const [memberFilter, setMemberFilter] = useState<"all" | TeamMember>("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    assignee: "Anirudh Singh" as TeamMember,
    vertical: "webcraft" as VerticalType | "internal",
    needs_approval: true,
    due_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    if (!res.ok) {
      notify("Create Failed", "Could not assign task.", "error");
      return;
    }
    setModalOpen(false);
    setForm({
      title: "",
      description: "",
      assignee: "Anirudh Singh",
      vertical: "webcraft",
      needs_approval: true,
      due_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    });
    notify("Task Assigned", `Assigned to ${form.assignee}`);
    await refreshData();
  }

  async function updateTask(payload: {
    id: string;
    status?: TeamTask["status"];
    approve?: boolean;
  }) {
    const res = await fetch("/api/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      notify(payload.approve ? "Deliverable Approved" : "Task Updated", "Synced to audit log.");
      await refreshData();
    }
  }

  return (
    <AppShell
      title="Team & Founder Approvals"
      subtitle="Assign deliverables to Tarun Singh, Anirudh Singh & Krishna Lodhi with 1-click sign-off"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setMemberFilter("all")}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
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
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
                    memberFilter === m
                      ? "bg-[#8B1E3F] text-white"
                      : "bg-[#FFF1F3] text-[#6E142C]"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <button
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
            >
              <Plus className="h-4 w-4" />
              Assign Task
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.team_tasks
              .filter((t) => memberFilter === "all" || t.assignee === memberFilter)
              .map((task) => (
                <div key={task.id} className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#8B1E3F]">
                        {task.vertical}
                      </span>
                      {task.needs_approval && !task.approved_at ? (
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
                    <p className="text-[10px] text-[#8B1E3F] font-semibold">
                      {task.approved_at
                        ? `Approved: ${formatIstRelativeAndExact(task.approved_at)}`
                        : `Assigned: ${formatIstRelativeAndExact(task.created_at)}`}
                    </p>

                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={task.status}
                        onChange={(e) =>
                          updateTask({
                            id: task.id,
                            status: e.target.value as TeamTask["status"],
                          })
                        }
                        className="rounded-xl border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs font-bold"
                      >
                        <option value="todo">To Do</option>
                        <option value="in_progress">In Progress</option>
                        <option value="review">In Review</option>
                        <option value="done">Done</option>
                      </select>

                      {task.needs_approval && !task.approved_at && (
                        <button
                          onClick={() => updateTask({ id: task.id, approve: true })}
                          className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold"
                        >
                          Approve
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">Assign Team Deliverable</h3>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Deliverable / Task Title
              </label>
              <input
                required
                placeholder="e.g. Edit 6 Bridal Reels"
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
                  Assign To Teammate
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
                  Agency Vertical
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
                  <option value="webcraft">WebCraft</option>
                  <option value="brandboost">BrandBoost</option>
                  <option value="tapserve">TapServe</option>
                  <option value="internal">Internal</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Target Due Date
              </label>
              <input
                required
                type="date"
                value={form.due_date}
                onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#4A3B40]">
              <input
                type="checkbox"
                checked={form.needs_approval}
                onChange={(e) => setForm((f) => ({ ...f, needs_approval: e.target.checked }))}
                className="accent-[#8B1E3F]"
              />
              Requires Founder Approval before completion
            </label>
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
                Assign Task
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
