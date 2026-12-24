import crypto from "crypto";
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
import {
  computeLeaveDays,
  computeNoticeType,
  detectLeaveOverlaps,
  formatLeaveDateRange,
} from "@/lib/leaves";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import { TEAM_ROSTER } from "@/lib/rbac";
import { normalizeDateToIso, sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { createLeaveRequestSchema } from "@/lib/validation";
import { LeaveRequest } from "@/types/vault";

export async function GET(req: Request) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    const db = await loadVaultSnapshot();
    const { searchParams } = new URL(req.url);
    const checkStart = searchParams.get("check_start")?.trim() || "";
    const checkEnd = searchParams.get("check_end")?.trim() || "";

    const allLeaves = db.leave_requests || [];
    const scoped =
      auth.session.role === "super_admin"
        ? allLeaves
        : allLeaves.filter(
            (lv) =>
              lv.member_email.toLowerCase() === auth.session.email.toLowerCase() ||
              lv.member_name.toLowerCase() === auth.session.name.toLowerCase()
          );

    const statusFilter = (searchParams.get("status") || "all").toLowerCase();
    const filtered =
      statusFilter === "all" ? scoped : scoped.filter((l) => l.status === statusFilter);

    const normCheckStart = checkStart ? normalizeDateToIso(checkStart, 0, true) : null;
    const normCheckEnd = checkEnd ? normalizeDateToIso(checkEnd, 0, true) : null;
    const overlapPreview =
      normCheckStart && normCheckEnd
        ? detectLeaveOverlaps({
            memberEmail: auth.session.email,
            memberName: auth.session.name,
            startDate: normCheckStart,
            endDate: normCheckEnd,
            existingLeaves: allLeaves,
            teamTasks: db.team_tasks || [],
          })
        : null;

    return NextResponse.json({
      ok: true,
      leaves: filtered,
      overlaps: overlapPreview,
    });
  } catch (err) {
    console.error("[LEAVES_GET_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load leave requests." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createLeaveRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const startDate = normalizeDateToIso(d.start_date, 0, true) || "";
    const endDate = normalizeDateToIso(d.end_date, 0, true) || "";
    const totalDays = computeLeaveDays(startDate, endDate, d.leave_type);

    if (!startDate || !endDate || totalDays <= 0) {
      return NextResponse.json(
        { error: "Valid Start Date and End Date are required (End date must be on or after Start date)." },
        { status: 400 }
      );
    }

    if (d.leave_type === "half_day" && startDate !== endDate) {
      return NextResponse.json(
        { error: "Half-Day leave must use the same Start Date and End Date." },
        { status: 400 }
      );
    }

    const db = await loadVaultSnapshot();
    const overlaps = detectLeaveOverlaps({
      memberEmail: auth.session.email,
      memberName: auth.session.name,
      startDate,
      endDate,
      existingLeaves: db.leave_requests || [],
      teamTasks: db.team_tasks || [],
    });

    const noticeType = computeNoticeType(startDate);
    const nowIso = new Date().toISOString();
    const record: LeaveRequest = {
      id: crypto.randomUUID(),
      member_email: auth.session.email,
      member_name: auth.session.name,
      member_role: auth.session.role,
      leave_type: d.leave_type,
      start_date: startDate,
      end_date: endDate,
      total_days: totalDays,
      reason: sanitizeText(d.reason, 1500),
      handover_to: sanitizeOptionalText(d.handover_to, 120),
      handover_notes: sanitizeOptionalText(d.handover_notes, 1000),
      notice_type: noticeType,
      status: "pending",
      approver_note: null,
      decided_by: null,
      decided_at: null,
      created_at: nowIso,
    };

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb
          .from("leave_requests")
          .insert(record)
          .select()
          .single();
        if (error || !data) throw new Error(error?.message || "Failed to save leave request");
        return data as LeaveRequest;
      },
      (localDb) => {
        localDb.leave_requests = [record, ...(localDb.leave_requests || [])];
        return record;
      }
    );

    const founder = TEAM_ROSTER.find((m) => m.role === "super_admin");
    const origin = (new URL(req.url).origin || "https://vault.tkwebsolutions.in").replace(/\/$/, "");
    const deepLink = `/team?tab=leaves&leave=${encodeURIComponent(created.id)}`;
    const rangeLabel = formatLeaveDateRange(startDate, endDate);
    const noticeLabel =
      noticeType === "same_day_uninformed" ? "Same-Day / Uninformed" : "Advance Notice";
    const overlapSummary =
      overlaps.overlappingLeaves.length > 0 || overlaps.overlappingTasks.length > 0
        ? `Overlaps: ${overlaps.overlappingLeaves.length} leave(s), ${overlaps.overlappingTasks.length} active task(s)`
        : "No overlapping tasks/leaves detected";

    const emailBody = [
      `${created.member_name} (${auth.session.designation}) submitted a leave request:`,
      `01. Leave Type: ${created.leave_type.replace("_", " ").toUpperCase()} (${created.total_days} day${created.total_days === 1 ? "" : "s"})`,
      `02. Dates: ${startDate} to ${endDate} (${rangeLabel})`,
      `03. Notice Classification: ${noticeLabel}`,
      `04. Reason (Karan): ${created.reason}`,
      ...(created.handover_to || created.handover_notes
        ? [
            `05. Handover: ${created.handover_to || "Not assigned"}${created.handover_notes ? ` — ${created.handover_notes}` : ""}`,
          ]
        : []),
      `06. Overlap Check: ${overlapSummary}`,
    ].join("\n");

    const dispatchedAtIst = formatIstEmailTimestamp(nowIso);
    const mailPayload = {
      referenceNo: `TK-LEAVE-${created.id.slice(0, 6).toUpperCase()}`,
      category: "update",
      priority: noticeType === "same_day_uninformed" || created.leave_type === "emergency" ? "urgent" : "high",
      audience: "internal_team",
      subject: `Leave Request: ${created.member_name} (${rangeLabel} • ${created.total_days}d)`,
      body: emailBody,
      preparedBy: `${created.member_name} (${auth.session.designation})`,
      recipientSummary: founder?.name || "Tarun Singh",
      dispatchedAtIst,
      validUntil: endDate,
      founderSeal: false,
      sealMeta: null,
      ctaUrl: `${origin}${deepLink}`,
      ctaLabel: "Review & Approve Leave in Vault",
      attachmentFilename: null,
    };

    let emailSent = false;
    let emailRef: string | null = null;
    if (founder?.primaryEmail) {
      const mailRes = await sendResendTransactionalEmail({
        to: founder.primaryEmail,
        subject: `[TK Leave] ${created.member_name} • ${rangeLabel} (${created.total_days}d)`,
        html: buildNoticeEmailHtml(mailPayload, db.settings),
        text: buildNoticeEmailText(mailPayload, db.settings),
        category: "alerts",
      });
      emailSent = mailRes.ok;
      emailRef = mailRes.id || null;
    }

    const pushDiag = await dispatchWebPushNotifications(db.push_subscriptions || [], {
      title: `Leave Request: ${created.member_name}`,
      body: `${rangeLabel} (${created.total_days}d) • ${created.reason.slice(0, 90)}`,
      excerpt: emailBody,
      priority:
        noticeType === "same_day_uninformed" || created.leave_type === "emergency"
          ? "urgent"
          : "high",
      category: "update",
      sender: created.member_name,
      deepLink,
      url: deepLink,
      tag: `tk-leave-${created.id}`,
      targetMemberNames: [founder?.name || "Tarun Singh"],
      targetEmails: founder ? [founder.primaryEmail, ...founder.aliases] : ["founder@tkwebsolutions.in"],
      includeUntagged: true,
    });

    await recordCommunicationLog({
      sender_name: auth.session.name,
      sender_role: auth.session.role,
      sender_email: auth.session.email,
      sender_session_id: buildSessionAuditId(auth.session),
      recipients: [
        {
          name: founder?.name || "Tarun Singh",
          role: "Founder & Super Admin",
          email: founder?.primaryEmail || "founder@tkwebsolutions.in",
          phone: founder?.phone || null,
          status: emailSent || pushDiag.sent > 0 ? "sent" : "queued",
        },
      ],
      channel: emailSent && pushDiag.sent > 0 ? "multi" : emailSent ? "email" : "push",
      category: "update",
      priority:
        noticeType === "same_day_uninformed" || created.leave_type === "emergency"
          ? "urgent"
          : "high",
      audience: "internal_team",
      subject: mailPayload.subject,
      full_message: emailBody,
      delivery_status: emailSent || pushDiag.sent > 0 ? "sent" : "queued",
      provider_ref: emailRef || `push:${pushDiag.sent}/${pushDiag.targeted}`,
      deep_link: deepLink,
      source_type: "leave_request",
      source_id: created.id,
      sent_at: emailSent || pushDiag.sent > 0 ? nowIso : null,
    });

    await recordAuditLog({
      actor: auth.session.name,
      action: "LEAVE_REQUEST_SUBMITTED",
      target: `${created.member_name} (${startDate} -> ${endDate}, ${created.total_days}d)`,
      new_value: `${created.leave_type} | ${noticeType} | ${created.reason.slice(0, 120)}`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json(
      {
        ok: true,
        leave: created,
        overlaps,
        notifications: {
          emailSent,
          push: pushDiag,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[LEAVES_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to submit leave request." },
      { status: 500 }
    );
  }
}
