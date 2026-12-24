import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { getSessionTtlSeconds } from "@/lib/session-edge";

export async function GET() {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;
  return NextResponse.json(
    {
      user: auth.session,
      expiresAt: new Date(auth.session.exp * 1000).toISOString(),
      ttlSeconds: getSessionTtlSeconds(),
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}
