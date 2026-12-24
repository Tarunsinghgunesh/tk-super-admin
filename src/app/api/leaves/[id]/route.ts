import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import {
  buildSessionAuditId,
  formatIstEmailTimestamp,
  recordCommunicationLog,
} from "@/lib/commsOutbox";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { sendResendTransactionalEmail } from "@/lib/email";
import { buildNoticeEmailHtml, buildNoticeEmailText } from "@/lib/emailTemplates";
import { formatLeaveDateRange } from "@/lib/leaves";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import { TEAM_ROSTER } from "@/lib/rbac";
import { sanitizeOptionalText } from "@/lib/sanitize";
import { updateLeaveDecisionSchema } from "@/lib/validation";
import { LeaveRequest, LeaveStatus } from "@/types/vault";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const leaveId = (id || "").trim();
    if (!leaveId) {
      return NextResponse.json({ error: "Leave request ID is required." }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateLeaveDecisionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if ((d.action === "approve" || d.action === "reject") && auth.session.role !== "super_admin") {
      return NextResponse.json(
        { error: "403 Forbidden: Only Super Admin (Tarun Singh) can approve or reject leave requests." },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const nextStatus: LeaveStatus =
      d.action === "approve"
        ? "approved"
        : d.action === "reject"
          ? "rejected"
          : "cancelled";
    const cleanNote = sanitizeOptionalText(d.approver_note, 800);

    const outcome = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: before } = await sb
          .from("leave_requests")
          .select("*")
          .eq("id", leaveId)
          .maybeSingle();
        if (!before) return null;
        const lvBefore = before as LeaveRequest;

        if (d.action === "cancel") {
          const isOwner =
            lvBefore.member_email.toLowerCase() === auth.session.email.toLowerCase() ||
            lvBefore.member_name.toLowerCase() === auth.session.name.toLowerCase();
          if (auth.session.role !== "super_admin" && (!isOwner || lvBefore.status !== "pending")) {
            throw new Error("FORBIDDEN_CANCEL");
          }
        }

        const { data: after, error } = await sb
          .from("leave_requests")
          .update({
            status: nextStatus,
            approver_note: cleanNote ?? lvBefore.approver_note,
            decided_by: auth.session.name,
            decided_at: nowIso,
          })
          .eq("id", leaveId)
          .select()
          .single();
        if (error || !after) throw new Error(error?.message || "Update failed");
        return { before: lvBefore, after: after as LeaveRequest };
      },
      (localDb) => {
        const row = (localDb.leave_requests || []).find((l) => l.id === leaveId);
        if (!row) return null;
        if (d.action === "cancel") {
          const isOwner =
            row.member_email.toLowerCase() === auth.session.email.toLowerCase() ||
            row.member_name.toLowerCase() === auth.session.name.toLowerCase();
          if (auth.session.role !== "super_admin" && (!isOwner || row.status !== "pending")) {
            throw new Error("FORBIDDEN_CANCEL");
          }
        }
        const before = { ...row };
        row.status = nextStatus;
        row.approver_note = cleanNote ?? row.approver_note;
        row.decided_by = auth.session.name;
        row.decided_at = nowIso;
        return { before, after: row };
      }
    ).catch((err) => {
      if (err instanceof Error && err.message === "FORBIDDEN_CANCEL") {
        return "FORBIDDEN" as const;
      }
      throw err;
    });

    if (outcome === "FORBIDDEN") {
      return NextResponse.json(
        { error: "403 Forbidden: You can only cancel your own pending leave requests." },
        { status: 403 }
      );
    }
    if (!outcome) {
      return NextResponse.json({ error: "Leave request not found." }, { status: 404 });
    }

    const updated = outcome.after;
    const ip = getClientIp(req.headers);

    await recordAuditLog({
      actor: auth.session.name,
      action: `LEAVE_REQUEST_${nextStatus.toUpperCase()}`,
      target: `${updated.member_name} (${updated.start_date} -> ${updated.end_date})`,
      old_value: outcome.before.status,
      new_value: `${nextStatus}${cleanNote ? ` | Note: ${cleanNote}` : ""}`,
      ip_address: ip,
    });

    let emailSent = false;
    let pushDiag = {
      sent: 0,
      failed: 0,
      expired_removed: 0,
      targeted: 0,
      no_subscriptions: true,
      vapidReady: false,
      vapidMismatch: false,
      results: [] as Array<{ endpoint_prefix: string; member_email: string | null; ok: boolean }>,
    };

    if (d.action === "approve" || d.action === "reject") {
      const db = await loadVaultSnapshot();
      const member = TEAM_ROSTER.find(
        (m) =>
          m.name.toLowerCase() === updated.member_name.toLowerCase() ||
          m.primaryEmail.toLowerCase() === updated.member_email.toLowerCase()
      );
      const origin = (new URL(req.url).origin || "https://vault.tkwebsolutions.in").replace(/\/$/, "");
      const deepLink = `/team?tab=leaves&leave=${encodeURIComponent(updated.id)}`;
      const rangeLabel = formatLeaveDateRange(updated.start_date, updated.end_date);
      const decisionLabel = nextStatus === "approved" ? "Approved" : "Rejected";
      const dispatchedAtIst = formatIstEmailTimestamp(nowIso);

      const decisionBody = [
        `Namaste ${updated.member_name},`,
        `Your leave request has been ${decisionLabel.toUpperCase()} by ${auth.session.name}:`,
        `01. Dates: ${updated.start_date} to ${updated.end_date} (${rangeLabel})`,
        `02. Duration: ${updated.total_days} day${updated.total_days === 1 ? "" : "s"} (${updated.leave_type.replace("_", " ").toUpperCase()})`,
        `03. Reason Submitted: ${updated.reason}`,
        ...(cleanNote ? [`04. Approver Note: ${cleanNote}`] : []),
      ].join("\n");

      const mailPayload = {
        referenceNo: `TK-LEAVE-${updated.id.slice(0, 6).toUpperCase()}`,
        category: "update",
        priority: nextStatus === "rejected" ? "high" : "normal",
        audience: "internal_team",
        subject: `Leave ${decisionLabel}: ${rangeLabel} (${updated.total_days}d)`,
        body: decisionBody,
        preparedBy: `${auth.session.name} (${auth.session.designation})`,
        recipientSummary: updated.member_name,
        dispatchedAtIst,
        validUntil: updated.end_date,
        founderSeal: false,
        sealMeta: null,
        ctaUrl: `${origin}${deepLink}`,
        ctaLabel: "Open Full Notice in Vault",
        attachmentFilename: null,
      };

      const targetEmail = updated.member_email || member?.primaryEmail;
      let emailRef: string | null = null;
      if (targetEmail) {
        const mailRes = await sendResendTransactionalEmail({
          to: targetEmail,
          subject: `[TK Leave ${decisionLabel}] ${rangeLabel} (${updated.total_days}d)`,
          html: buildNoticeEmailHtml(mailPayload, db.settings),
          text: buildNoticeEmailText(mailPayload, db.settings),
          category: "alerts",
        });
        emailSent = mailRes.ok;
        emailRef = mailRes.id || null;
      }

      pushDiag = await dispatchWebPushNotifications(db.push_subscriptions || [], {
        title: `Leave ${decisionLabel}: ${rangeLabel}`,
        body: cleanNote
          ? `${decisionLabel} by ${auth.session.name}: ${cleanNote}`
          : `${decisionLabel} by ${auth.session.name} (${updated.total_days}d)`,
        excerpt: decisionBody,
        priority: nextStatus === "rejected" ? "high" : "normal",
        category: "update",
        sender: auth.session.name,
        deepLink,
        url: deepLink,
        tag: `tk-leave-decision-${updated.id}`,
        targetMemberNames: [updated.member_name],
        targetEmails: member
          ? [updated.member_email, member.primaryEmail, ...member.aliases]
          : [updated.member_email],
        includeUntagged: member?.role === "super_admin",
      });

      await recordCommunicationLog({
        sender_name: auth.session.name,
        sender_role: auth.session.role,
        sender_email: auth.session.email,
        sender_session_id: buildSessionAuditId(auth.session),
        recipients: [
          {
            name: updated.member_name,
            role: member?.designation || "Team Member",
            email: targetEmail || null,
            phone: member?.phone || null,
            status: emailSent || pushDiag.sent > 0 ? "sent" : "queued",
          },
        ],
        channel: emailSent && pushDiag.sent > 0 ? "multi" : emailSent ? "email" : "push",
        category: "update",
        priority: nextStatus === "rejected" ? "high" : "normal",
        audience: "internal_team",
        subject: mailPayload.subject,
        full_message: decisionBody,
        delivery_status: emailSent || pushDiag.sent > 0 ? "sent" : "queued",
        provider_ref: emailRef || `push:${pushDiag.sent}/${pushDiag.targeted}`,
        deep_link: deepLink,
        source_type: "leave_request",
        source_id: updated.id,
        sent_at: emailSent || pushDiag.sent > 0 ? nowIso : null,
      });
    }

    return NextResponse.json({
      ok: true,
      leave: updated,
      notifications: {
        emailSent,
        push: pushDiag,
      },
    });
  } catch (err) {
    console.error("[LEAVES_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update leave request." },
      { status: 500 }
    );
  }
}
