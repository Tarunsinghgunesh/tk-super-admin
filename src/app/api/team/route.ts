import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession, requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { notifySuperAdminTaskEvent, notifyTaskAssignment } from "@/lib/notifications";
import { getClientIp } from "@/lib/rateLimit";
import { normalizeDateToIso, sanitizeText } from "@/lib/sanitize";
import { createTaskSchema, updateTaskSchema } from "@/lib/validation";
import { TeamTask } from "@/types/vault";

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(["super_admin", "manager"], "assigning team tasks");
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();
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
      accepted_at: null,
      completed_at: null,
      updated_at: nowIso,
      due_date: normalizeDateToIso(d.due_date, 7, false) as string,
      created_at: nowIso,
    };

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        let { data, error } = await sb.from("team_tasks").insert(row).select().single();
        if (error && /accepted_at|completed_at|updated_at/i.test(error.message)) {
          const legacyRow = { ...row };
          delete legacyRow.accepted_at;
          delete legacyRow.completed_at;
          delete legacyRow.updated_at;
          const retry = await sb.from("team_tasks").insert(legacyRow).select().single();
          data = retry.data;
          error = retry.error;
        }
        if (error || !data) throw new Error(error?.message || "Insert failed");
        return data as TeamTask;
      },
      (db) => {
        db.team_tasks.unshift(row);
        return row;
      }
    );

    const origin = new URL(req.url).origin;
    const notifications = await notifyTaskAssignment({
      task: created,
      assignedBy: auth.session.name,
      isReassignment: false,
      appOrigin: origin,
      actorSession: auth.session,
    }).catch(() => ({
      emailSent: false,
      emailRecipient: null,
      pushSent: 0,
      pushTargeted: 0,
    }));

    await recordAuditLog({
      actor: auth.session.name,
      action: "TEAM_TASK_CREATED",
      target: `${created.title} -> ${created.assignee}`,
      new_value: `status=${created.status}, priority=${created.priority || "normal"}, mail=${notifications.emailSent}, push=${notifications.pushSent}`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, task: created, notifications }, { status: 201 });
  } catch (err) {
    console.error("[TEAM_TASK_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create team task." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateTaskSchema.safeParse(body);
    if (!parsed.success || !parsed.data.id) {
      return NextResponse.json({ error: "Validation failed." }, { status: 400 });
    }

    const d = parsed.data;
    const taskId = d.id as string;
    const { role, name } = auth.session;

    if ((d.approve || d.status === "paid") && role !== "super_admin") {
      return NextResponse.json(
        { error: "403 Forbidden: Only Super Admin can approve tasks or set Paid status." },
        { status: 403 }
      );
    }

    if (
      (d.assignee !== undefined || d.priority !== undefined) &&
      role !== "super_admin" &&
      role !== "manager"
    ) {
      return NextResponse.json(
        { error: "403 Forbidden: Only Super Admin or Manager can reassign tasks or priorities." },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();

    const result = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: before } = await sb
          .from("team_tasks")
          .select("*")
          .eq("id", taskId)
          .single();
        if (!before) return null;

        const taskBefore = before as TeamTask;
        if (role !== "super_admin" && role !== "manager" && taskBefore.assignee.toLowerCase() !== name.toLowerCase()) {
          throw new Error("FORBIDDEN_SELF_ONLY");
        }

        const patch: Partial<TeamTask> = { updated_at: nowIso };
        if (d.workflow_action === "accept") {
          patch.accepted_at = taskBefore.accepted_at || nowIso;
          if (taskBefore.status === "new" || taskBefore.status === "todo") {
            patch.status = "in_progress";
          }
        } else if (d.workflow_action === "complete") {
          patch.completed_at = nowIso;
          patch.accepted_at = taskBefore.accepted_at || nowIso;
          patch.status = "delivered";
          patch.needs_approval = true;
        }
        if (d.status !== undefined) {
          patch.status = d.status;
          if ((d.status === "in_progress" || d.status === "shoot" || d.status === "editing") && !taskBefore.accepted_at) {
            patch.accepted_at = nowIso;
          }
          if ((d.status === "delivered" || d.status === "done") && !taskBefore.completed_at) {
            patch.completed_at = nowIso;
          }
        }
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
          patch.approved_at = nowIso;
          if (!taskBefore.completed_at) patch.completed_at = nowIso;
        }

        let { data: after, error } = await sb
          .from("team_tasks")
          .update(patch)
          .eq("id", taskId)
          .select()
          .single();

        if (error && /accepted_at|completed_at|updated_at/i.test(error.message)) {
          const fallbackPatch = { ...patch };
          delete fallbackPatch.accepted_at;
          delete fallbackPatch.completed_at;
          delete fallbackPatch.updated_at;
          const retry = await sb
            .from("team_tasks")
            .update(fallbackPatch)
            .eq("id", taskId)
            .select()
            .single();
          after = retry.data;
          error = retry.error;
        }

        if (error || !after) return null;
        return { before: taskBefore, after: after as TeamTask };
      },
      (db) => {
        const row = db.team_tasks.find((t) => t.id === taskId);
        if (!row) return null;
        if (role !== "super_admin" && role !== "manager" && row.assignee.toLowerCase() !== name.toLowerCase()) {
          throw new Error("FORBIDDEN_SELF_ONLY");
        }
        const before = { ...row };
        row.updated_at = nowIso;
        if (d.workflow_action === "accept") {
          row.accepted_at = row.accepted_at || nowIso;
          if (row.status === "new" || row.status === "todo") {
            row.status = "in_progress";
          }
        } else if (d.workflow_action === "complete") {
          row.completed_at = nowIso;
          row.accepted_at = row.accepted_at || nowIso;
          row.status = "delivered";
          row.needs_approval = true;
        }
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
          row.approved_at = nowIso;
          if (!row.completed_at) row.completed_at = nowIso;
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

    const origin = new URL(req.url).origin;
    if (result.before.assignee !== result.after.assignee) {
      await notifyTaskAssignment({
        task: result.after,
        assignedBy: name,
        isReassignment: true,
        appOrigin: origin,
        actorSession: auth.session,
      }).catch(() => undefined);
    }

    if (
      d.workflow_action === "complete" ||
      ((result.after.status === "delivered" || result.after.status === "done") &&
        result.before.status !== result.after.status)
    ) {
      await notifySuperAdminTaskEvent({
        task: result.after,
        event: "completed",
        actorName: name,
        appOrigin: origin,
        actorSession: auth.session,
      }).catch(() => undefined);
    } else if (d.workflow_action === "accept") {
      await notifySuperAdminTaskEvent({
        task: result.after,
        event: "accepted",
        actorName: name,
        appOrigin: origin,
        actorSession: auth.session,
      }).catch(() => undefined);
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
  } catch (err) {
    console.error("[TEAM_TASK_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update task." },
      { status: 500 }
    );
  }
}
