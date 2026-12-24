import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { buildSessionAuditId, recordCommunicationLog } from "@/lib/commsOutbox";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { loadServerPdfAssets } from "@/lib/pdfAssetsServer";
import {
  generateClientAgreementPdf,
  generateClientInvoicePdf,
  generateTeamAgreementPdf,
} from "@/lib/pdfGenerator";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail } from "@/lib/sanitize";
import { sendDocumentPdfEmailSchema } from "@/lib/validation";

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(req: Request) {
  const auth = await requireVaultRoles(
    ["super_admin", "manager", "account_manager"],
    "sending document PDF emails"
  );
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = sendDocumentPdfEmailSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (d.doc_type === "team_agreement" && auth.session.role !== "super_admin") {
    return NextResponse.json(
      { error: "403 Forbidden: Only Super Admin can email official Team Member Agreements." },
      { status: 403 }
    );
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (!resendKey) {
    return NextResponse.json(
      {
        error:
          "Binary PDF attachments require RESEND_API_KEY on the server. Add RESEND_API_KEY (Mail relays without binary attachment support cannot send PDF attachments).",
      },
      { status: 500 }
    );
  }

  const db = await loadVaultSnapshot();
  const s = db.settings;
  const assets = await loadServerPdfAssets();
  const toEmail = sanitizeEmail(d.to_email);

  let pdfBytes: Uint8Array;
  let filename = "document.pdf";
  let docNumber = "";
  let docLabel = "";

  if (d.doc_type === "team_agreement") {
    const agr = (db.team_agreements || []).find((a) => a.id === d.doc_id);
    if (!agr) {
      return NextResponse.json({ error: "Team agreement not found." }, { status: 404 });
    }
    if (agr.status === "draft") {
      return NextResponse.json(
        { error: "Explicit Dispatch Gate: Click 'Send to Member Dashboard' before emailing this agreement." },
        { status: 400 }
      );
    }
    pdfBytes = await generateTeamAgreementPdf(agr, s, assets);
    docNumber = agr.agreement_number;
    docLabel = `${agr.title} (${agr.member_name})`;
    filename = `${agr.agreement_number}-${agr.member_name.replace(/\s+/g, "-")}.pdf`;
  } else if (d.doc_type === "client_agreement") {
    const agr = (db.agreements || []).find((a) => a.id === d.doc_id);
    if (!agr) {
      return NextResponse.json({ error: "Client agreement not found." }, { status: 404 });
    }
    pdfBytes = await generateClientAgreementPdf(agr, s, assets);
    docNumber = agr.agreement_number;
    docLabel = `${agr.title} (${agr.business_name})`;
    filename = `${agr.agreement_number}.pdf`;
  } else {
    const inv = (db.invoices || []).find((i) => i.id === d.doc_id);
    if (!inv) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }
    pdfBytes = await generateClientInvoicePdf(inv, s, assets);
    docNumber = inv.invoice_number;
    docLabel = `${inv.invoice_number} (${inv.business_name})`;
    filename = `${inv.invoice_number}.pdf`;
  }

  const safeFilename = filename.replace(/[^A-Za-z0-9._-]/g, "_");
  const pdfBase64 = Buffer.from(pdfBytes).toString("base64");

  const html = `
  <div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;border:1px solid #F3C6D0;border-radius:16px;overflow:hidden;background:#FFFFFF;color:#1F171A;">
    <div style="background:linear-gradient(135deg,#8B1E3F,#6E142C);color:#FFFFFF;padding:22px 24px;">
      <p style="margin:0;font-size:18px;font-weight:800;letter-spacing:0.02em;">${escapeHtml(s.company_name.toUpperCase())}</p>
      <p style="margin:4px 0 0;font-size:12px;color:#FDE2E7;font-style:italic;">"From Dreams.... to Digital Reality."</p>
    </div>
    <div style="padding:24px;">
      <p style="margin:0 0 14px;font-size:15px;font-weight:700;color:#6E142C;">${escapeHtml(d.greeting)}</p>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.65;color:#1F171A;white-space:pre-line;">${escapeHtml(d.message_body)}</p>
      <div style="background:#FFF1F3;border:1px solid #F3C6D0;border-radius:12px;padding:12px 16px;font-size:12px;color:#5E4A51;">
        <strong style="color:#6E142C;">Attached PDF Document:</strong> <code>${escapeHtml(safeFilename)}</code><br/>
        <strong style="color:#6E142C;">Reference:</strong> ${escapeHtml(docLabel)}
      </div>
      <p style="margin:18px 0 0;font-size:12px;color:#5E4A51;">
        Warm regards,<br/>
        <strong style="color:#6E142C;">${escapeHtml(s.founder_name)}</strong> — Founder, ${escapeHtml(s.company_name)}
      </p>
    </div>
    <div style="background:#6E142C;color:#FDE2E7;padding:12px 24px;font-size:11px;text-align:center;">
      ${escapeHtml(s.company_website)} | ${escapeHtml(s.company_phone)} | ${escapeHtml(s.company_email)} | Bharatpur, Rajasthan
    </div>
  </div>`;

  const fromEmail =
    process.env.EMAIL_FROM?.trim() || "TK Web Solutions <hello@tkwebsolutions.in>";

  const resendRes = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [toEmail],
      reply_to: "hello@tkwebsolutions.in",
      subject: d.subject,
      html,
      text: `${d.greeting}\n\n${d.message_body}\n\nAttached PDF: ${safeFilename}\n\n— ${s.founder_name}, ${s.company_name}`,
      attachments: [
        {
          filename: safeFilename,
          content: pdfBase64,
        },
      ],
    }),
  });

  const resendText = await resendRes.text();
  let resendJson: { id?: string; message?: string } = {};
  try {
    resendJson = JSON.parse(resendText);
  } catch {
    resendJson = { message: resendText };
  }

  if (!resendRes.ok) {
    return NextResponse.json(
      {
        error: `Resend rejected PDF email (${resendRes.status}): ${resendJson.message || "Verify domain/API key"}`,
      },
      { status: 502 }
    );
  }

  const nowIso = new Date().toISOString();
  await recordCommunicationLog({
    sender_name: auth.session.name,
    sender_role: auth.session.role,
    sender_email: auth.session.email,
    sender_session_id: buildSessionAuditId(auth.session),
    recipients: [
      {
        name: docLabel,
        email: toEmail,
        status: "sent",
        detail: `Resend ID: ${resendJson.id || "ok"}`,
      },
    ],
    channel: "email",
    category: "update",
    priority: "normal",
    audience: d.doc_type === "team_agreement" ? "internal_team" : "client_shareable",
    subject: d.subject,
    full_message: `${d.greeting}\n\n${d.message_body}`,
    attachment_filename: safeFilename,
    delivery_status: "sent",
    provider_ref: resendJson.id || null,
    deep_link: d.doc_type === "team_agreement" ? "/team" : "/billing",
    source_type: d.doc_type,
    source_id: d.doc_id,
    sent_at: nowIso,
  });

  await mutateLocalOrSupabase(
    async (sb) => {
      const table =
        d.doc_type === "team_agreement"
          ? "team_agreements"
          : d.doc_type === "client_agreement"
            ? "agreements"
            : "invoices";
      await sb.from(table).update({ pdf_emailed_at: nowIso }).eq("id", d.doc_id);
      return true;
    },
    (localDb) => {
      if (d.doc_type === "team_agreement") {
        const rec = (localDb.team_agreements || []).find((a) => a.id === d.doc_id);
        if (rec) rec.pdf_emailed_at = nowIso;
      } else if (d.doc_type === "client_agreement") {
        const rec = (localDb.agreements || []).find((a) => a.id === d.doc_id);
        if (rec) rec.pdf_emailed_at = nowIso;
      } else {
        const rec = (localDb.invoices || []).find((i) => i.id === d.doc_id);
        if (rec) rec.pdf_emailed_at = nowIso;
      }
      return true;
    }
  );

  await recordAuditLog({
    actor: auth.session.name,
    action: "PDF_EMAIL_SENT",
    target: `${docNumber} -> ${toEmail}`,
    new_value: `type=${d.doc_type} | file=${safeFilename} | pdf_emailed_at=${nowIso} | ResendID=${resendJson.id || "ok"}`,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({
    ok: true,
    id: resendJson.id || null,
    to: toEmail,
    filename: safeFilename,
    pdf_emailed_at: nowIso,
  });
}
