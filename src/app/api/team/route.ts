import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession, requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { normalizeDateToIso, sanitizeText } from "@/lib/sanitize";
import { createTaskSchema, updateTaskSchema } from "@/lib/validation";
import { TeamTask } from "@/types/vault";

export async function POST(req: Request) {
  const auth = await requireVaultRoles(["super_admin", "manager"], "assigning team tasks");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const row: TeamTask = {
    id: crypto.randomUUID(),
    title: sanitizeText(d.title, 180),
    description: sanitizeText(d.description, 1000),
    assignee: d.assignee,
    vertical: d.vertical,
    priority: d.priority || "normal",
    status: d.status,
    needs_approval: d.needs_approval,
    approved_by: null,
    approved_at: null,
    due_date: normalizeDateToIso(d.due_date, 7, false) as string,
    created_at: new Date().toISOString(),
  };

  const created = await mutateLocalOrSupabase(
    async (sb) => {
      const { data, error } = await sb.from("team_tasks").insert(row).select().single();
      if (error || !data) throw new Error(error?.message || "Insert failed");
      return data as TeamTask;
    },
    (db) => {
      db.team_tasks.unshift(row);
      return row;
    }
  );

  await recordAuditLog({
    actor: auth.session.name,
    action: "TEAM_TASK_CREATED",
    target: `${created.title} -> ${created.assignee}`,
    new_value: `status=${created.status}, priority=${created.priority || "normal"}, needs_approval=${created.needs_approval}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, task: created }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = updateTaskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const { role, name } = auth.session;

  // Only Super Admin can approve or mark tasks paid/override across all members
  if ((d.approve || d.status === "paid") && role !== "super_admin") {
    return NextResponse.json(
      { error: "403 Forbidden: Only Super Admin can approve tasks or set Paid status." },
      { status: 403 }
    );
  }

  if ((d.assignee !== undefined || d.priority !== undefined) && role !== "super_admin" && role !== "manager") {
    return NextResponse.json(
      { error: "403 Forbidden: Only Super Admin or Manager can reassign tasks or priorities." },
      { status: 403 }
    );
  }

  const result = await mutateLocalOrSupabase(
    async (sb) => {
      const { data: before } = await sb.from("team_tasks").select("*").eq("id", d.id).single();
      if (!before) return null;

      const taskBefore = before as TeamTask;
      if ((role === "media" || role === "account_manager") && taskBefore.assignee !== name) {
        throw new Error("FORBIDDEN_SELF_ONLY");
      }

      const patch: Partial<TeamTask> = {};
      if (d.status !== undefined) patch.status = d.status;
      if (d.assignee !== undefined && (role === "super_admin" || role === "manager")) {
        patch.assignee = d.assignee;
      }
      if (d.priority !== undefined && (role === "super_admin" || role === "manager")) {
        patch.priority = d.priority;
      }
      if (d.needs_approval !== undefined && (role === "super_admin" || role === "manager")) {
        patch.needs_approval = d.needs_approval;
      }
      if (d.approve && role === "super_admin") {
        patch.needs_approval = false;
        patch.status = d.status || "delivered";
        patch.approved_by = name;
        patch.approved_at = new Date().toISOString();
      }

      const { data: after, error } = await sb
        .from("team_tasks")
        .update(patch)
        .eq("id", d.id)
        .select()
        .single();
      if (error || !after) return null;
      return { before: taskBefore, after: after as TeamTask };
    },
    (db) => {
      const row = db.team_tasks.find((t) => t.id === d.id);
      if (!row) return null;
      if ((role === "media" || role === "account_manager") && row.assignee !== name) {
        throw new Error("FORBIDDEN_SELF_ONLY");
      }
      const before = { ...row };
      if (d.status !== undefined) row.status = d.status;
      if (d.assignee !== undefined && (role === "super_admin" || role === "manager")) {
        row.assignee = d.assignee;
      }
      if (d.priority !== undefined && (role === "super_admin" || role === "manager")) {
        row.priority = d.priority;
      }
      if (d.needs_approval !== undefined && (role === "super_admin" || role === "manager")) {
        row.needs_approval = d.needs_approval;
      }
      if (d.approve && role === "super_admin") {
        row.needs_approval = false;
        row.status = d.status || "delivered";
        row.approved_by = name;
        row.approved_at = new Date().toISOString();
      }
      return { before, after: row };
    }
  ).catch((err) => {
    if (err instanceof Error && err.message === "FORBIDDEN_SELF_ONLY") {
      return "FORBIDDEN" as const;
    }
    throw err;
  });

  if (result === "FORBIDDEN") {
    return NextResponse.json(
      { error: "403 Forbidden: You can only update status on tasks assigned to you." },
      { status: 403 }
    );
  }

  if (!result) {
    return NextResponse.json({ error: "Task not found." }, { status: 404 });
  }

  await recordAuditLog({
    actor: auth.session.name,
    action: d.approve ? "TEAM_TASK_APPROVED" : "TEAM_TASK_UPDATED",
    target: `${result.after.title} (${result.after.assignee})`,
    old_value: `${result.before.status}${result.before.needs_approval ? " (Needs Approval)" : ""}`,
    new_value: `${result.after.status}${result.after.approved_by ? ` (Approved by ${result.after.approved_by})` : ""}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, task: result.after });
}
