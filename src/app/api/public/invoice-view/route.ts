import { NextResponse } from "next/server";
import { loadVaultSnapshot } from "@/lib/db";
import { renderPrintableInvoiceHtml } from "@/lib/invoiceHtml";
import { verifyInvoiceViewToken } from "@/lib/invoiceToken";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/rateLimit";

export async function GET(req: Request) {
  const ip = getClientIp(req.headers);
  const limit = checkSlidingWindowRateLimit(`pub_inv:${ip}`, 120, 60 * 1000, true);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const { searchParams } = new URL(req.url);
  const token = searchParams.get("token") || "";
  const inv = verifyInvoiceViewToken(token);
  if (!inv) {
    return NextResponse.json({ error: "Invalid or expired invoice link." }, { status: 403 });
  }

  const db = await loadVaultSnapshot();
  const html = renderPrintableInvoiceHtml(inv, db.settings, true);
  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
