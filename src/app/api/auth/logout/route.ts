import { NextResponse } from "next/server";
import { clearSessionCookie, getFounderSession } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";

export async function POST(req: Request) {
  const session = await getFounderSession();
  const ip = getClientIp(req.headers);

  if (session) {
    await recordAuditLog({
      actor: session.name,
      action: "LOGOUT",
      target: "TK Super Admin Vault",
      ip_address: ip,
    });
  }

  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response, req);
  return response;
}
