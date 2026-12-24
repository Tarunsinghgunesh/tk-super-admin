import crypto from "crypto";
import {
  buildSessionAuditId,
  formatIstEmailTimestamp,
  recordCommunicationLog,
} from "./commsOutbox";
import { loadVaultSnapshot } from "./db";
import { sendResendTransactionalEmail } from "./email";
import { buildNoticeEmailHtml, buildNoticeEmailText } from "./emailTemplates";
import { dispatchWebPushNotifications } from "./push";
import { TEAM_ROSTER } from "./rbac";
import { SessionPayload } from "./session-edge";
import {
  CommsPriority,
  CommunicationRecipient,
  TeamTask,
} from "@/types/vault";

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
  const nowIso = new Date().toISOString();
  const dispatchedAtIst = formatIstEmailTimestamp(nowIso);
  const dbSnapshot = await loadVaultSnapshot();

  const label = isReassignment ? "Task Reassigned" : "New Task Assigned";
  const subject = `[TK Vault] ${label}: ${task.title} (${priority.toUpperCase()})`;
  const bodyLines = [
    `Namaste ${task.assignee},`,
    `${assignedBy} ${isReassignment ? "reassigned a task to you" : "assigned a new task to you"} on TK Team Board.`,
    `01. Task Title: ${task.title}`,
    `02. Vertical: ${task.vertical.toUpperCase()}`,
    `03. Priority: ${priority.toUpperCase()}`,
    `04. Due Date: ${task.due_date}`,
    ...(task.description ? [`05. Brief: ${task.description}`] : []),
    `Open Team Board to click Accept Task and update live status.`,
  ].join("\n");

  const emailNoticePayload = {
    referenceNo: `TK-TASK-${logId.slice(0, 6).toUpperCase()}`,
    category: "task",
    priority,
    audience: "internal_team",
    subject: `${label}: ${task.title}`,
    body: bodyLines,
    preparedBy: assignedBy,
    recipientSummary: task.assignee,
    dispatchedAtIst,
    validUntil: task.due_date,
    founderSeal: false,
    sealMeta: null,
    ctaUrl: boardUrl,
    ctaLabel: "Open Full Notice in Vault",
    attachmentFilename: null,
  };
  const plainText = buildNoticeEmailText(emailNoticePayload, dbSnapshot.settings);

  let emailSent = false;
  let emailRef: string | null = null;
  let emailErrMsg: string | undefined;

  if (recipientEmail) {
    const html = buildNoticeEmailHtml(emailNoticePayload, dbSnapshot.settings);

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
    const pushRes = await dispatchWebPushNotifications(dbSnapshot.push_subscriptions, {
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
  const dbSnapshot = await loadVaultSnapshot();
  const eventTimeIst = formatIstEmailTimestamp(
    (event === "completed" ? task.completed_at : task.accepted_at) || new Date().toISOString()
  );
  const superAdminBody = [
    `Namaste ${founder?.name || "Tarun Singh"},`,
    `${actorName} has ${event === "accepted" ? "accepted" : "marked as completed"} the task below:`,
    `01. Task: ${task.title}`,
    `02. Vertical: ${task.vertical.toUpperCase()}`,
    `03. Timestamp: ${eventTimeIst}`,
  ].join("\n");

  const noticePayload = {
    referenceNo: `TK-TASK-${logId.slice(0, 6).toUpperCase()}`,
    category: "task",
    priority,
    audience: "internal_team",
    subject: `${actionLabel}: ${task.title}`,
    body: superAdminBody,
    preparedBy: actorName,
    recipientSummary: founder?.name || "Tarun Singh",
    dispatchedAtIst: eventTimeIst,
    validUntil: task.due_date,
    founderSeal: false,
    sealMeta: null,
    ctaUrl: boardUrl,
    ctaLabel: "Open Full Notice in Vault",
    attachmentFilename: null,
  };
  const textBody = buildNoticeEmailText(noticePayload, dbSnapshot.settings);

  if (event === "completed" && founder?.primaryEmail && actorName !== founder.name) {
    const subject = `[TK Vault] Task Completed by ${actorName}: ${task.title}`;
    const html = buildNoticeEmailHtml(noticePayload, dbSnapshot.settings);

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
