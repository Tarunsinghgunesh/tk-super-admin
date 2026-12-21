import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { loadVaultSnapshot } from "@/lib/db";
import { loadServerPdfAssets } from "@/lib/pdfAssetsServer";
import {
  generateClientAgreementPdf,
  generateClientInvoicePdf,
  generateTeamAgreementPdf,
} from "@/lib/pdfGenerator";

export async function GET(req: Request) {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type");
  const id = searchParams.get("id");
  const inline = searchParams.get("inline") === "1";

  if (!type || !id) {
    return NextResponse.json({ error: "type and id query parameters are required." }, { status: 400 });
  }

  const db = await loadVaultSnapshot();
  const assets = await loadServerPdfAssets();
  const { role, email, name } = auth.session;

  let pdfBytes: Uint8Array | null = null;
  let filename = "document.pdf";

  if (type === "team_agreement") {
    const agr = (db.team_agreements || []).find((a) => a.id === id);
    if (!agr) {
      return NextResponse.json({ error: "Team agreement not found." }, { status: 404 });
    }
    const isRecipient =
      agr.member_email.toLowerCase() === email.toLowerCase() ||
      agr.member_name.toLowerCase() === name.toLowerCase();
    if (role !== "super_admin" && (!isRecipient || agr.status === "draft")) {
      return NextResponse.json({ error: "403 Forbidden: Access denied." }, { status: 403 });
    }
    pdfBytes = await generateTeamAgreementPdf(agr, db.settings, assets);
    filename = `${agr.agreement_number}-${agr.member_name.replace(/\s+/g, "-")}.pdf`;
  } else if (type === "client_agreement") {
    if (role !== "super_admin" && role !== "manager") {
      return NextResponse.json({ error: "403 Forbidden." }, { status: 403 });
    }
    const agr = (db.agreements || []).find((a) => a.id === id);
    if (!agr) {
      return NextResponse.json({ error: "Client agreement not found." }, { status: 404 });
    }
    pdfBytes = await generateClientAgreementPdf(agr, db.settings, assets);
    filename = `${agr.agreement_number}.pdf`;
  } else if (type === "invoice") {
    if (role !== "super_admin" && role !== "manager" && role !== "account_manager") {
      return NextResponse.json({ error: "403 Forbidden." }, { status: 403 });
    }
    const inv = (db.invoices || []).find((i) => i.id === id);
    if (!inv) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }
    pdfBytes = await generateClientInvoicePdf(inv, db.settings, assets);
    filename = `${inv.invoice_number}.pdf`;
  } else {
    return NextResponse.json({ error: "Unsupported PDF document type." }, { status: 400 });
  }

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "Cache-Control": "no-store",
    },
  });
}
