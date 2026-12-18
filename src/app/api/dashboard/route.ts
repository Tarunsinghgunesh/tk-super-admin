import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { isSupabaseConfigured, loadVaultSnapshot } from "@/lib/db";

export async function GET() {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  const snapshot = await loadVaultSnapshot();
  return NextResponse.json({
    ...snapshot,
    integrations: {
      supabase: isSupabaseConfigured(),
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      vapid: Boolean(
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() &&
          process.env.VAPID_PRIVATE_KEY?.trim()
      ),
      resend: Boolean(process.env.RESEND_API_KEY?.trim()),
      webhook: Boolean(process.env.INBOX_WEBHOOK_SECRET?.trim()),
    },
  });
}
