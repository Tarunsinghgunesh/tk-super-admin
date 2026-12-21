import { NextResponse } from "next/server";
import { askFounderAi } from "@/lib/aiEngine";
import { requireVaultRoles } from "@/lib/auth";
import { loadVaultSnapshot } from "@/lib/db";
import { sanitizeText } from "@/lib/sanitize";
import { aiAskSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const auth = await requireVaultRoles(
    ["super_admin", "manager", "account_manager"],
    "querying Ask AI Assistant"
  );
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = aiAskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Question must be 2–800 characters." }, { status: 400 });
  }

  const question = sanitizeText(parsed.data.question, 800);
  const db = await loadVaultSnapshot();
  const result = await askFounderAi(question, db);

  return NextResponse.json({
    ok: true,
    question,
    answer: result.answer,
    provider: result.provider,
  });
}
