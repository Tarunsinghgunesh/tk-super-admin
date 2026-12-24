import crypto from "crypto";
import { buildSessionAuditId, recordCommunicationLog } from "./commsOutbox";
import { loadVaultSnapshot } from "./db";
import { sendResendTransactionalEmail } from "./email";
import { dispatchWebPushNotifications } from "./push";
import { TEAM_ROSTER } from "./rbac";
import { SessionPayload } from "./session-edge";
import {
  CommsPriority,
  CommunicationRecipient,
  TeamTask,
} from "@/types/vault";

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function findRosterMemberByName(name: string) {
  return TEAM_ROSTER.find(
    (m) => m.name.trim().toLowerCase() === name.trim().toLowerCase()
  );
}

export interface DispatchTaskNotificationSummary {
  emailSent: boolean;
  emailRecipient: string | null;
  pushSent: number;
  pushTargeted: number;
  logId: string;
}

export async function notifyTaskAssignment(params: {
  task: TeamTask;
  assignedBy: string;
  actorSession?: Pick<SessionPayload, "name" | "role" | "email" | "iat"> | null;
  isReassignment?: boolean;
  appOrigin?: string;
}): Promise<DispatchTaskNotificationSummary> {
  const { task, assignedBy, actorSession, isReassignment = false, appOrigin } = params;
  const member = findRosterMemberByName(task.assignee);
  const recipientEmail = member?.primaryEmail || null;
  const origin = (appOrigin || "https://vault.tkwebsolutions.in").replace(/\/$/, "");
  const logId = crypto.randomUUID();
  const deepLink = `/comms?notice=${encodeURIComponent(logId)}`;
  const boardUrl = `${origin}/team`;
  const priority = (task.priority || "normal") as CommsPriority;

  const label = isReassignment ? "Task Reassigned" : "New Task Assigned";
  const subject = `[TK Vault] ${label}: ${task.title} (${priority.toUpperCase()})`;
  const plainText = [
    `Namaste ${task.assignee},`,
    ``,
    `${assignedBy} ${isReassignment ? "reassigned a task to you" : "assigned a new task to you"} in TK Super Admin Vault:`,
    ``,
    `Task: ${task.title}`,
    `Vertical: ${task.vertical.toUpperCase()}`,
    `Priority: ${priority.toUpperCase()}`,
    `Due Date: ${task.due_date}`,
    task.description ? `Details: ${task.description}` : ``,
    ``,
    `Open your Team & Work Board to click "Accept Task" and track progress:`,
    boardUrl,
    ``,
    `— TK Web Solutions Vault OS`,
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  let emailSent = false;
  let emailRef: string | null = null;
  let emailErrMsg: string | undefined;

  if (recipientEmail) {
    const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #F3C6D0;border-radius:16px;overflow:hidden;background:#FFFFFF;color:#1F171A;">
      <div style="background:linear-gradient(135deg,#8B1E3F,#6E142C);color:#FFFFFF;padding:20px 24px;">
        <p style="margin:0;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#FDE2E7;">TK Web Solutions • Work Assignment</p>
        <h2 style="margin:6px 0 0;font-size:18px;">${escapeHtml(label)}: ${escapeHtml(task.title)}</h2>
      </div>
      <div style="padding:22px 24px;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 12px;">Namaste <strong>${escapeHtml(task.assignee)}</strong>,</p>
        <p style="margin:0 0 14px;color:#5E4A51;">
          <strong>${escapeHtml(assignedBy)}</strong> ${isReassignment ? "reassigned" : "assigned"} a task to you on the TK Team Board.
        </p>
        <div style="background:#FFF1F3;border:1px solid #F3C6D0;border-radius:12px;padding:14px 16px;font-size:13px;margin-bottom:16px;">
          <p style="margin:0 0 6px;"><strong style="color:#6E142C;">Title:</strong> ${escapeHtml(task.title)}</p>
          <p style="margin:0 0 6px;"><strong style="color:#6E142C;">Vertical:</strong> ${escapeHtml(task.vertical.toUpperCase())} &nbsp;|&nbsp; <strong style="color:#6E142C;">Priority:</strong> ${escapeHtml(priority.toUpperCase())}</p>
          <p style="margin:0 0 6px;"><strong style="color:#6E142C;">Due Date:</strong> ${escapeHtml(task.due_date)}</p>
          ${task.description ? `<p style="margin:8px 0 0;color:#4A3B40;">${escapeHtml(task.description)}</p>` : ""}
        </div>
        <a href="${escapeHtml(boardUrl)}" style="display:inline-block;background:#8B1E3F;color:#FFFFFF;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:10px;font-size:13px;">
          Open Team Board &amp; Accept Task →
        </a>
      </div>
      <div style="background:#6E142C;color:#FDE2E7;padding:10px 24px;font-size:11px;text-align:center;">
        TK Web Solutions Vault • vault.tkwebsolutions.in
      </div>
    </div>`;

    const mailRes = await sendResendTransactionalEmail({
      to: recipientEmail,
      subject,
      html,
      text: plainText,
      category: "alerts",
      replyTo: "hello@tkwebsolutions.in",
    });
    emailSent = mailRes.ok;
    emailRef = mailRes.id || null;
    emailErrMsg = mailRes.error;
    if (!mailRes.ok && !mailRes.skipped) {
      console.error("[TASK_ASSIGN_EMAIL_ERROR]", mailRes.error);
    }
  }

  let pushSent = 0;
  let pushTargeted = 0;
  try {
    const db = await loadVaultSnapshot();
    const pushRes = await dispatchWebPushNotifications(db.push_subscriptions, {
      title: `${label}: ${task.title}`,
      body: `Assigned by ${assignedBy} • Due ${task.due_date}`,
      excerpt: task.description || `${task.title} — Due ${task.due_date} (${priority.toUpperCase()})`,
      priority,
      category: "task",
      sender: assignedBy,
      deepLink,
      url: deepLink,
      logId,
      tag: `tk-task-${task.id}`,
      targetMemberNames: [task.assignee],
      targetEmails: member ? [member.primaryEmail, ...member.aliases] : undefined,
      includeUntagged: member?.role === "super_admin",
    });
    pushSent = pushRes.sent;
    pushTargeted = pushRes.targeted;
  } catch (err) {
    console.error("[TASK_ASSIGN_PUSH_ERROR]", err);
  }

  const recipientRow: CommunicationRecipient = {
    name: task.assignee,
    role: member?.designation || "Team Member",
    email: recipientEmail,
    phone: member?.phone || null,
    status: emailSent || pushSent > 0 ? "sent" : emailErrMsg ? "failed" : "queued",
    detail: `Mail=${emailSent ? "OK" : emailErrMsg || "Skipped"}, Push=${pushSent}/${pushTargeted}`,
  };

  await recordCommunicationLog({
    id: logId,
    sender_name: actorSession?.name || assignedBy,
    sender_role: actorSession?.role || "super_admin",
    sender_email: actorSession?.email || "founder@tkwebsolutions.in",
    sender_session_id: buildSessionAuditId(actorSession),
    recipients: [recipientRow],
    channel: emailSent && pushSent > 0 ? "multi" : emailSent ? "email" : "push",
    category: "task",
    priority,
    audience: "internal_team",
    subject,
    full_message: plainText,
    delivery_status: emailSent || pushSent > 0 ? "sent" : emailErrMsg ? "failed" : "queued",
    provider_ref: emailRef || `push:${pushSent}/${pushTargeted}`,
    deep_link: deepLink,
    source_type: "task",
    source_id: task.id,
  });

  return {
    emailSent,
    emailRecipient: recipientEmail,
    pushSent,
    pushTargeted,
    logId,
  };
}

export async function notifySuperAdminTaskEvent(params: {
  task: TeamTask;
  event: "accepted" | "completed";
  actorName: string;
  actorSession?: Pick<SessionPayload, "name" | "role" | "email" | "iat"> | null;
  appOrigin?: string;
}): Promise<{ emailSent: boolean; pushSent: number }> {
  const { task, event, actorName, actorSession, appOrigin } = params;
  const founder = TEAM_ROSTER.find((m) => m.role === "super_admin");
  const origin = (appOrigin || "https://vault.tkwebsolutions.in").replace(/\/$/, "");
  const logId = crypto.randomUUID();
  const deepLink = `/comms?notice=${encodeURIComponent(logId)}`;
  const boardUrl = `${origin}/team`;

  const actionLabel = event === "accepted" ? "Task Accepted" : "Task Marked Completed";
  const priority: CommsPriority = event === "completed" ? "high" : "normal";

  let pushSent = 0;
  try {
    const db = await loadVaultSnapshot();
    const pushRes = await dispatchWebPushNotifications(db.push_subscriptions, {
      title: `${actionLabel}: ${task.title}`,
      body: `${actorName} (${task.vertical.toUpperCase()}) • Due ${task.due_date}`,
      excerpt: `${actorName} updated task "${task.title}" (${event}). Due ${task.due_date}.`,
      priority,
      category: "task",
      sender: actorName,
      deepLink,
      url: deepLink,
      logId,
      tag: `tk-task-${event}-${task.id}`,
      targetMemberNames: founder ? [founder.name] : ["Tarun Singh"],
      targetEmails: founder ? [founder.primaryEmail, ...founder.aliases] : ["founder@tkwebsolutions.in"],
      includeUntagged: true,
    });
    pushSent = pushRes.sent;
  } catch (err) {
    console.error("[SUPER_ADMIN_TASK_PUSH_ERROR]", err);
  }

  let emailSent = false;
  let emailRef: string | null = null;
  const textBody = [
    `Namaste ${founder?.name || "Tarun Singh"},`,
    ``,
    `${actorName} has ${event === "accepted" ? "accepted" : "marked as completed"} the task:`,
    `Task: ${task.title}`,
    `Vertical: ${task.vertical.toUpperCase()}`,
    `Timestamp: ${(event === "completed" ? task.completed_at : task.accepted_at) || new Date().toISOString()}`,
    ``,
    `Open Team Board:`,
    boardUrl,
  ].join("\n");

  if (event === "completed" && founder?.primaryEmail && actorName !== founder.name) {
    const subject = `[TK Vault] Task Completed by ${actorName}: ${task.title}`;
    const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #F3C6D0;border-radius:14px;overflow:hidden;background:#FFFFFF;color:#1F171A;">
      <div style="background:linear-gradient(135deg,#8B1E3F,#6E142C);color:#FFFFFF;padding:18px 22px;">
        <p style="margin:0;font-size:11px;text-transform:uppercase;color:#FDE2E7;">TK Vault • Super Admin Status Alert</p>
        <h2 style="margin:6px 0 0;font-size:17px;">${escapeHtml(actionLabel)}: ${escapeHtml(task.title)}</h2>
      </div>
      <div style="padding:20px 22px;font-size:13px;line-height:1.6;">
        <p style="margin:0 0 12px;"><strong>${escapeHtml(actorName)}</strong> completed <strong>${escapeHtml(task.title)}</strong> (${escapeHtml(task.vertical.toUpperCase())}).</p>
        <a href="${escapeHtml(boardUrl)}" style="display:inline-block;background:#8B1E3F;color:#FFFFFF;text-decoration:none;font-weight:700;padding:10px 16px;border-radius:10px;font-size:12px;">
          Review &amp; Approve Task →
        </a>
      </div>
    </div>`;

    const mailRes = await sendResendTransactionalEmail({
      to: founder.primaryEmail,
      subject,
      html,
      text: textBody,
      category: "alerts",
    });
    emailSent = mailRes.ok;
    emailRef = mailRes.id || null;
  }

  await recordCommunicationLog({
    id: logId,
    sender_name: actorSession?.name || actorName,
    sender_role: actorSession?.role || "media",
    sender_email: actorSession?.email || "team@tkwebsolutions.in",
    sender_session_id: buildSessionAuditId(actorSession),
    recipients: [
      {
        name: founder?.name || "Tarun Singh",
        role: "Founder & Super Admin",
        email: founder?.primaryEmail || "founder@tkwebsolutions.in",
        phone: founder?.phone || null,
        status: emailSent || pushSent > 0 ? "sent" : "queued",
      },
    ],
    channel: emailSent && pushSent > 0 ? "multi" : emailSent ? "email" : "push",
    category: "task",
    priority,
    audience: "internal_team",
    subject: `${actionLabel}: ${task.title}`,
    full_message: textBody,
    delivery_status: emailSent || pushSent > 0 ? "sent" : "queued",
    provider_ref: emailRef || `push:${pushSent}`,
    deep_link: deepLink,
    source_type: "task",
    source_id: task.id,
  });

  return { emailSent, pushSent };
}
