import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";

export async function GET() {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;
  return NextResponse.json({ user: auth.session });
}
