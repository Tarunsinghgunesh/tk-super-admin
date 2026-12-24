import { LeaveNoticeType, LeaveRequest, LeaveType, TeamTask } from "@/types/vault";

export function formatIstYmd(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function isValidIsoYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const d = new Date(`${ymd}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd;
}

export function computeLeaveDays(
  startDate: string,
  endDate: string,
  leaveType: LeaveType
): number {
  if (!isValidIsoYmd(startDate) || !isValidIsoYmd(endDate)) return 0;
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (endMs < startMs) return -1;
  if (leaveType === "half_day") return 0.5;
  const diffDays = Math.round((endMs - startMs) / 86400000);
  return diffDays + 1;
}

export function computeNoticeType(startDate: string): LeaveNoticeType {
  const todayIst = formatIstYmd();
  if (startDate <= todayIst) return "same_day_uninformed";
  return "advance";
}

export function formatLeaveDateRange(startDate: string, endDate: string): string {
  if (!isValidIsoYmd(startDate) || !isValidIsoYmd(endDate)) {
    return `${startDate} - ${endDate}`;
  }
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  const fmtDayMonth = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
  });
  const fmtFull = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  if (startDate === endDate) {
    return fmtFull.format(s);
  }
  if (s.getUTCFullYear() === e.getUTCFullYear()) {
    return `${fmtDayMonth.format(s)} - ${fmtFull.format(e)}`;
  }
  return `${fmtFull.format(s)} - ${fmtFull.format(e)}`;
}

export interface LeaveOverlapResult {
  overlappingLeaves: Array<{
    id: string;
    start_date: string;
    end_date: string;
    status: string;
    leave_type: string;
  }>;
  overlappingTasks: Array<{
    id: string;
    title: string;
    due_date: string;
    vertical: string;
    status: string;
  }>;
}

export function detectLeaveOverlaps(params: {
  memberEmail: string;
  memberName: string;
  startDate: string;
  endDate: string;
  excludeLeaveId?: string;
  existingLeaves: LeaveRequest[];
  teamTasks: TeamTask[];
}): LeaveOverlapResult {
  const {
    memberEmail,
    memberName,
    startDate,
    endDate,
    excludeLeaveId,
    existingLeaves,
    teamTasks,
  } = params;
  const emailLower = memberEmail.trim().toLowerCase();
  const nameLower = memberName.trim().toLowerCase();

  const overlappingLeaves = (existingLeaves || [])
    .filter((lv) => {
      if (excludeLeaveId && lv.id === excludeLeaveId) return false;
      if (lv.status !== "pending" && lv.status !== "approved") return false;
      const sameMember =
        lv.member_email.trim().toLowerCase() === emailLower ||
        lv.member_name.trim().toLowerCase() === nameLower;
      if (!sameMember) return false;
      return lv.start_date <= endDate && lv.end_date >= startDate;
    })
    .map((lv) => ({
      id: lv.id,
      start_date: lv.start_date,
      end_date: lv.end_date,
      status: lv.status,
      leave_type: lv.leave_type,
    }));

  const overlappingTasks = (teamTasks || [])
    .filter((t) => {
      if (t.assignee.trim().toLowerCase() !== nameLower) return false;
      if (t.status === "delivered" || t.status === "paid" || t.status === "done") return false;
      return t.due_date >= startDate && t.due_date <= endDate;
    })
    .map((t) => ({
      id: t.id,
      title: t.title,
      due_date: t.due_date,
      vertical: t.vertical,
      status: t.status,
    }));

  return { overlappingLeaves, overlappingTasks };
}
