import { loadVaultSnapshot, mutateLocalOrSupabase } from "./db";
import { resolveAuthorizedMemberByEmail, TEAM_ROSTER } from "./rbac";
import { TeamMemberAccessControl } from "@/types/vault";

export const MAX_OTP_ACCOUNT_FAILURES = 5;
export const OTP_LOCKOUT_MINUTES = 30;

function defaultEntry(): TeamMemberAccessControl {
  return {
    enabled: true,
    otpLocked: false,
    lockedUntil: null,
    failedOtpCount: 0,
    lastLockedIp: null,
    updatedAt: new Date().toISOString(),
  };
}

export async function getAllTeamAccessControls(): Promise<
  Record<string, TeamMemberAccessControl>
> {
  const db = await loadVaultSnapshot();
  const saved = db.settings.team_access_controls || {};
  const merged: Record<string, TeamMemberAccessControl> = {};
  for (const member of TEAM_ROSTER) {
    const existing = saved[member.id];
    merged[member.id] = existing ? { ...defaultEntry(), ...existing } : defaultEntry();
    if (member.role === "super_admin") {
      // Super Admin account cannot be permanently disabled
      merged[member.id].enabled = true;
    }
  }
  return merged;
}

export function evaluateMemberAccess(
  memberId: string,
  role: string,
  controls: Record<string, TeamMemberAccessControl>
): { allowed: boolean; status: 403 | 423; reason?: string; state: TeamMemberAccessControl } {
  const state = controls[memberId] || defaultEntry();
  if (role !== "super_admin" && state.enabled === false) {
    return {
      allowed: false,
      status: 403,
      reason: "403 Forbidden: Your Vault access has been disabled by Super Admin.",
      state,
    };
  }

  if (state.otpLocked) {
    const lockUntilMs = state.lockedUntil ? Date.parse(state.lockedUntil) : 0;
    if (!lockUntilMs || lockUntilMs > Date.now()) {
      const minsLeft = lockUntilMs
        ? Math.max(1, Math.ceil((lockUntilMs - Date.now()) / 60000))
        : OTP_LOCKOUT_MINUTES;
      return {
        allowed: false,
        status: 423,
        reason: `Account locked due to ${MAX_OTP_ACCOUNT_FAILURES} failed OTP attempts. Ask Super Admin to unlock or wait ${minsLeft} min.`,
        state,
      };
    }
  }

  return { allowed: true, status: 403, state };
}

export async function checkEmailAccessNow(email: string): Promise<{
  allowed: boolean;
  status: 403 | 423;
  reason?: string;
}> {
  const member = resolveAuthorizedMemberByEmail(email);
  if (!member) {
    return {
      allowed: false,
      status: 403,
      reason: "403 Forbidden: Unauthorized account.",
    };
  }
  const controls = await getAllTeamAccessControls();
  const check = evaluateMemberAccess(member.id, member.role, controls);
  return { allowed: check.allowed, status: check.status, reason: check.reason };
}

async function persistControlsMap(
  controls: Record<string, TeamMemberAccessControl>
): Promise<Record<string, TeamMemberAccessControl>> {
  return mutateLocalOrSupabase(
    async (sb) => {
      const { error } = await sb
        .from("app_settings")
        .update({
          team_access_controls: controls,
          updated_at: new Date().toISOString(),
        })
        .eq("id", "default");
      if (error) {
        // Ignore column missing gracefully so in-memory/audit still completes
        console.warn("[ACCESS_CONTROLS_SUPABASE_WARN]", error.message);
      }
      return controls;
    },
    (db) => {
      db.settings.team_access_controls = controls;
      db.settings.updated_at = new Date().toISOString();
      return controls;
    }
  );
}

export async function recordAccountOtpFailure(
  memberId: string,
  ip: string
): Promise<{ lockedNow: boolean; failedOtpCount: number }> {
  const controls = await getAllTeamAccessControls();
  const current = controls[memberId] || defaultEntry();
  const prevLockExpired =
    current.otpLocked && current.lockedUntil && Date.parse(current.lockedUntil) <= Date.now();
  const nextCount = (prevLockExpired ? 0 : current.failedOtpCount || 0) + 1;
  const lockedNow = nextCount >= MAX_OTP_ACCOUNT_FAILURES;

  controls[memberId] = {
    ...current,
    failedOtpCount: nextCount,
    otpLocked: lockedNow,
    lockedUntil: lockedNow
      ? new Date(Date.now() + OTP_LOCKOUT_MINUTES * 60_000).toISOString()
      : null,
    lastLockedIp: lockedNow ? ip : current.lastLockedIp || null,
    updatedAt: new Date().toISOString(),
  };

  await persistControlsMap(controls);
  return { lockedNow, failedOtpCount: nextCount };
}

export async function clearAccountOtpFailure(memberId: string): Promise<void> {
  const controls = await getAllTeamAccessControls();
  const current = controls[memberId] || defaultEntry();
  if (!current.otpLocked && current.failedOtpCount === 0) return;
  controls[memberId] = {
    ...current,
    failedOtpCount: 0,
    otpLocked: false,
    lockedUntil: null,
    updatedAt: new Date().toISOString(),
  };
  await persistControlsMap(controls);
}

export async function updateMemberAccessControl(params: {
  memberId: string;
  enabled?: boolean;
  unlockOtp?: boolean;
}): Promise<Record<string, TeamMemberAccessControl>> {
  const member = TEAM_ROSTER.find((m) => m.id === params.memberId);
  if (!member) {
    throw new Error("Team member not found.");
  }
  const controls = await getAllTeamAccessControls();
  const current = controls[member.id] || defaultEntry();
  const next = { ...current, updatedAt: new Date().toISOString() };

  if (params.enabled !== undefined) {
    if (member.role === "super_admin" && !params.enabled) {
      throw new Error("Super Admin access cannot be disabled.");
    }
    next.enabled = params.enabled;
  }
  if (params.unlockOtp) {
    next.otpLocked = false;
    next.failedOtpCount = 0;
    next.lockedUntil = null;
  }

  controls[member.id] = next;
  return persistControlsMap(controls);
}
