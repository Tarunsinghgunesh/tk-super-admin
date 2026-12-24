import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { notifySuperAdminTaskEvent, notifyTaskAssignment } from "@/lib/notifications";
import { getClientIp } from "@/lib/rateLimit";
import { updateTaskSchema } from "@/lib/validation";
import { TeamTask } from "@/types/vault";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const cleanId = decodeURIComponent(id || "").trim();
    if (!cleanId) {
      return NextResponse.json({ error: "Task ID is required." }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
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
          .eq("id", cleanId)
          .single();
        if (!before) return null;

        const taskBefore = before as TeamTask;
        const isSelf = taskBefore.assignee.toLowerCase() === name.toLowerCase();
        if (role !== "super_admin" && role !== "manager" && !isSelf) {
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
          if (
            (d.status === "in_progress" || d.status === "shoot" || d.status === "editing") &&
            !taskBefore.accepted_at
          ) {
            patch.accepted_at = nowIso;
          }
          if (
            (d.status === "delivered" || d.status === "done") &&
            !taskBefore.completed_at
          ) {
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
          .eq("id", cleanId)
          .select()
          .single();

        // Fallback if Section 20 timestamps (accepted_at/completed_at/updated_at) haven't been migrated yet
        if (error && /accepted_at|completed_at|updated_at/i.test(error.message)) {
          const fallbackPatch = { ...patch };
          delete fallbackPatch.accepted_at;
          delete fallbackPatch.completed_at;
          delete fallbackPatch.updated_at;
          const retry = await sb
            .from("team_tasks")
            .update(fallbackPatch)
            .eq("id", cleanId)
            .select()
            .single();
          after = retry.data;
          error = retry.error;
        }

        if (error) {
          throw new Error(error.message || "Failed to update task.");
        }
        if (!after) return null;
        return { before: taskBefore, after: after as TeamTask };
      },
      (db) => {
        const row = db.team_tasks.find((t) => t.id === cleanId);
        if (!row) return null;
        const isSelf = row.assignee.toLowerCase() === name.toLowerCase();
        if (role !== "super_admin" && role !== "manager" && !isSelf) {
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

        if (d.status !== undefined) {
          row.status = d.status;
          if (
            (d.status === "in_progress" || d.status === "shoot" || d.status === "editing") &&
            !row.accepted_at
          ) {
            row.accepted_at = nowIso;
          }
          if ((d.status === "delivered" || d.status === "done") && !row.completed_at) {
            row.completed_at = nowIso;
          }
        }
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
        { error: "403 Forbidden: You can only accept or complete tasks assigned to you." },
        { status: 403 }
      );
    }

    if (!result) {
      return NextResponse.json({ error: "Task not found." }, { status: 404 });
    }

    const origin = new URL(req.url).origin;
    const ip = getClientIp(req.headers);

    if (d.workflow_action === "accept") {
      await recordAuditLog({
        actor: name,
        action: "TEAM_TASK_ACCEPTED",
        target: `${result.after.title} (${result.after.assignee})`,
        old_value: result.before.status,
        new_value: `${result.after.status} | accepted_at=${result.after.accepted_at || nowIso}`,
        ip_address: ip,
      });
      await notifySuperAdminTaskEvent({
        task: result.after,
        event: "accepted",
        actorName: name,
        appOrigin: origin,
        actorSession: auth.session,
      }).catch(() => undefined);
    } else if (
      d.workflow_action === "complete" ||
      ((result.after.status === "delivered" || result.after.status === "done") &&
        result.before.status !== result.after.status)
    ) {
      await recordAuditLog({
        actor: name,
        action: "TEAM_TASK_COMPLETED",
        target: `${result.after.title} (${result.after.assignee})`,
        old_value: result.before.status,
        new_value: `${result.after.status} | completed_at=${result.after.completed_at || nowIso}`,
        ip_address: ip,
      });
      await notifySuperAdminTaskEvent({
        task: result.after,
        event: "completed",
        actorName: name,
        appOrigin: origin,
        actorSession: auth.session,
      }).catch(() => undefined);
    } else {
      await recordAuditLog({
        actor: name,
        action: d.approve ? "TEAM_TASK_APPROVED" : "TEAM_TASK_UPDATED",
        target: `${result.after.title} (${result.after.assignee})`,
        old_value: `${result.before.status} (${result.before.assignee})`,
        new_value: `${result.after.status} (${result.after.assignee})${result.after.approved_by ? ` • Approved by ${result.after.approved_by}` : ""}`,
        ip_address: ip,
      });
    }

    if (result.before.assignee !== result.after.assignee) {
      await notifyTaskAssignment({
        task: result.after,
        assignedBy: name,
        isReassignment: true,
        appOrigin: origin,
        actorSession: auth.session,
      }).catch(() => undefined);
    }

    return NextResponse.json({ ok: true, task: result.after });
  } catch (err) {
    console.error("[TASKS_ID_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update task." },
      { status: 500 }
    );
  }
}
