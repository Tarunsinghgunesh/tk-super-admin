import { NextResponse } from "next/server";
import {
  getAllTeamAccessControls,
  updateMemberAccessControl,
} from "@/lib/accessControl";
import { requireVaultRoles } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { clearRateLimit, getClientIp } from "@/lib/rateLimit";
import { TEAM_ROSTER } from "@/lib/rbac";

export async function GET() {
  try {
    const auth = await requireVaultRoles(
      ["super_admin"],
      "viewing team access controls"
    );
    if (!auth.ok) return auth.response;

    const controls = await getAllTeamAccessControls();
    return NextResponse.json({
      members: TEAM_ROSTER.map((m) => ({
        ...m,
        access: controls[m.id],
      })),
    });
  } catch (err) {
    console.error("[ACCESS_CONTROL_GET_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load access controls." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin"],
      "updating team access controls & unlocking accounts"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const raw = body as Record<string, unknown>;
    const memberId = String(raw.memberId || "").trim();
    const enabled = typeof raw.enabled === "boolean" ? raw.enabled : undefined;
    const unlockOtp = Boolean(raw.unlockOtp);

    if (!memberId) {
      return NextResponse.json({ error: "memberId is required." }, { status: 400 });
    }

    const member = TEAM_ROSTER.find((m) => m.id === memberId);
    if (!member) {
      return NextResponse.json({ error: "Team member not found." }, { status: 404 });
    }

    const controls = await updateMemberAccessControl({ memberId, enabled, unlockOtp });
    if (unlockOtp && controls[memberId]?.lastLockedIp) {
      clearRateLimit(`login_fail:${controls[memberId].lastLockedIp}`);
    }

    await recordAuditLog({
      actor: auth.session.name,
      action: unlockOtp ? "ACCOUNT_OTP_UNLOCKED" : "TEAM_ACCESS_UPDATED",
      target: `${member.name} (${member.primaryEmail})`,
      new_value: `${enabled !== undefined ? `enabled=${enabled}` : ""}${unlockOtp ? " otpUnlocked=true" : ""}`.trim(),
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, controls });
  } catch (err) {
    console.error("[ACCESS_CONTROL_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update access control." },
      { status: 400 }
    );
  }
}
