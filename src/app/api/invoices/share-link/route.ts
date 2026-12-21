import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { createInvoiceViewToken } from "@/lib/invoiceToken";
import { sendInvoiceEmailSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const auth = await requireVaultRoles(
    ["super_admin", "manager", "account_manager"],
    "creating invoice share links"
  );
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = sendInvoiceEmailSchema.omit({ to_email: true }).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid invoice payload." }, { status: 400 });
  }

  const d = parsed.data;
  const token = createInvoiceViewToken({
    ...d,
    payments: d.payments.map((p, i) => ({ ...p, id: p.id || `tx-${i + 1}` })),
  });
  const origin = new URL(req.url).origin;
  const url = `${origin}/api/public/invoice-view?token=${encodeURIComponent(token)}`;
  return NextResponse.json({ ok: true, url });
}
