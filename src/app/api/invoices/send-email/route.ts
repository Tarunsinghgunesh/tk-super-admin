import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { buildSessionAuditId, recordCommunicationLog } from "@/lib/commsOutbox";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { sendResendTransactionalEmail } from "@/lib/email";
import { antiAutolinkHtml, escapeEmailHtml, wrapEmailShell } from "@/lib/emailTemplates";
import { createInvoiceViewToken } from "@/lib/invoiceToken";
import { loadServerPdfAssets } from "@/lib/pdfAssetsServer";
import { generateClientInvoicePdf } from "@/lib/pdfGenerator";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail, sanitizeText } from "@/lib/sanitize";
import { sendInvoiceEmailSchema } from "@/lib/validation";

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatINR(v: number): string {
  return `₹${Math.round(v).toLocaleString("en-IN")}`;
}

export async function POST(req: Request) {
  const auth = await requireVaultRoles(
    ["super_admin", "manager", "account_manager"],
    "sending invoice emails"
  );
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = sendInvoiceEmailSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (!resendKey) {
    return NextResponse.json(
      { error: "RESEND_API_KEY is not configured in server environment." },
      { status: 500 }
    );
  }

  const d = parsed.data;
  const toEmail = sanitizeEmail(d.to_email);
  const db = await loadVaultSnapshot();
  const s = db.settings;

  const paidToDate = d.payments
    .filter((p) => p.status === "SUCCESS")
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const balanceDue = Math.max(0, d.total_amount - paidToDate);
  const latestTx = d.payments[d.payments.length - 1];

  const isAdvance = Boolean(d.advance_request);
  const advanceAmount = Math.round(
    d.advance_amount && d.advance_amount > 0
      ? d.advance_amount
      : paidToDate <= 0
        ? d.total_amount * 0.5
        : balanceDue * 0.5
  );
  const remainingAfterAdvance = Math.max(0, d.total_amount - paidToDate - advanceAmount);

  const statusPill = isAdvance
    ? { label: "50% ADVANCE REQUEST", bg: "#8B1E3F" }
    : balanceDue <= 0 && d.total_amount > 0
      ? { label: "PAID", bg: "#059669" }
      : paidToDate > 0
        ? { label: "PARTIALLY PAID", bg: "#d97706" }
        : { label: "UNPAID", bg: "#8B1E3F" };

  const greetingHtml = d.greeting?.trim()
    ? `${escapeHtml(d.greeting.trim())}`
    : isAdvance
      ? `Namaste <strong>${escapeHtml(d.client_name)}</strong> ji! Here is your <strong>50% Advance Payment Request</strong> from <strong>${escapeHtml(s.company_name)}</strong>. <em>Advance confirm hote hi hum aaj hi kaam start kar denge.</em>`
      : paidToDate > 0 && !d.reminder_only
        ? `Namaste <strong>${escapeHtml(d.client_name)}</strong> ji, thank you so much for your payment! We truly appreciate your trust in <strong>${escapeHtml(s.company_name)}</strong>.`
        : `Namaste <strong>${escapeHtml(d.client_name)}</strong> ji, hope you're doing well! Here is your official invoice / gentle payment reminder from <strong>${escapeHtml(s.company_name)}</strong>.`;

  const customBodyHtml = d.custom_body?.trim()
    ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#1F171A;white-space:pre-line;">${escapeHtml(d.custom_body.trim())}</p>`
    : "";

  const subject = d.custom_subject?.trim()
    ? sanitizeText(d.custom_subject.trim(), 220)
    : isAdvance
      ? `50% Advance Request (${formatINR(advanceAmount)}): ${d.business_name} | ${s.company_name}`
      : d.reminder_only
        ? `Payment Reminder: ${d.invoice_number} — Balance Due ${formatINR(balanceDue)} | ${s.company_name}`
        : `Invoice ${d.invoice_number} (${statusPill.label}) — ${d.business_name} | ${s.company_name}`;

  const itemRowsHtml = d.items
    .map(
      (item, idx) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;color:#5E4A51;">${idx + 1}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;font-weight:700;color:#6E142C;">${escapeHtml(item.service || item.description)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;color:#5E4A51;">${escapeHtml(item.description)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;text-align:right;color:#1F171A;">${item.qty}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;text-align:right;color:#1F171A;">${formatINR(item.rate)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;text-align:right;font-weight:800;color:#1F171A;">${formatINR(item.amount)}</td>
      </tr>`
    )
    .join("");

  const paymentRowsHtml =
    d.payments.length > 0
      ? d.payments
          .map(
            (p, idx) => `
          <tr>
            <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;color:#5E4A51;">${idx + 1}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;color:#1F171A;">${escapeHtml(p.date)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;color:#1F171A;">${escapeHtml(p.method)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;font-family:monospace;font-weight:700;color:#1F171A;">${escapeHtml(p.utr_ref || "—")}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;text-align:right;color:#047857;font-weight:700;">${formatINR(p.amount)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #FFF1F3;text-align:center;"><span style="background:#ECFDF5;color:#047857;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:800;">${escapeHtml(p.status)}</span></td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="6" style="padding:10px;text-align:center;color:#5E4A51;">No payments recorded yet.</td></tr>`;

  const normalizedPayments = d.payments.map((p, i) => ({
    id: p.id || `tx-${i + 1}`,
    date: p.date,
    method: p.method,
    utr_ref: p.utr_ref,
    amount: p.amount,
    status: p.status,
  }));

  const origin = new URL(req.url).origin;
  const viewToken = createInvoiceViewToken({
    invoice_number: d.invoice_number,
    invoice_date: d.invoice_date,
    due_date: d.due_date,
    client_name: d.client_name,
    business_name: d.business_name,
    client_phone: d.client_phone,
    client_email: toEmail,
    lead_id: d.lead_id,
    items: d.items,
    payments: normalizedPayments,
    subtotal: d.subtotal,
    gst_rate: d.gst_rate,
    gst_amount: d.gst_amount,
    total_amount: d.total_amount,
  });
  const pdfViewUrl = `${origin}/api/public/invoice-view?token=${encodeURIComponent(viewToken)}`;
  const upiVpa = s.default_upi_vpa?.trim() || "tarun.8240@ptyes";
  const upiAmount = isAdvance ? advanceAmount : balanceDue;
  const upiLink = isAdvance
    ? `upi://pay?pa=${encodeURIComponent(upiVpa)}&pn=TK%20Web%20Solutions&am=${advanceAmount}&cu=INR`
    : `upi://pay?pa=${encodeURIComponent(upiVpa)}&pn=${encodeURIComponent(s.company_name)}&am=${upiAmount}&cu=INR&tn=${encodeURIComponent(d.invoice_number)}`;
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(upiLink)}`;

  const assets = await loadServerPdfAssets();
  const pdfBytes = await generateClientInvoicePdf(
    {
      invoice_number: d.invoice_number,
      invoice_date: d.invoice_date,
      due_date: d.due_date,
      client_name: d.client_name,
      business_name: d.business_name,
      client_phone: d.client_phone,
      client_email: toEmail,
      lead_id: d.lead_id,
      items: d.items,
      payments: normalizedPayments,
      subtotal: d.subtotal,
      gst_rate: d.gst_rate,
      gst_amount: d.gst_amount,
      total_amount: d.total_amount,
      exp: Math.floor(Date.now() / 1000) + 90 * 86400,
    },
    s,
    assets
  );

  const html = wrapEmailShell({
    previewText: `${d.invoice_number} — ${statusPill.label} (${d.business_name})`,
    settings: s,
    innerTableRows: `
      <tr>
        <td bgcolor="#6B1228" style="background-color:#6B1228;padding:20px 24px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td valign="middle">
                <h1 style="margin:0;font-size:18px;letter-spacing:0.4px;color:#FFFFFF;">${antiAutolinkHtml(s.company_name.toUpperCase(), "#FFFFFF")}</h1>
                <p style="margin:4px 0 0;font-size:11.5px;color:#FDF2F5;font-style:italic;">"From Dreams.... to Digital Reality."</p>
              </td>
              <td align="right" valign="middle">
                <span style="display:inline-block;background-color:${statusPill.bg};color:#FFFFFF;padding:4px 10px;border-radius:999px;font-size:10.5px;font-weight:800;">${escapeEmailHtml(statusPill.label)}</span>
                <p style="margin:6px 0 0;font-size:12.5px;font-weight:800;color:#FFFFFF;">${antiAutolinkHtml(d.invoice_number, "#FFFFFF")}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:22px 24px;">
          <p style="margin:0 0 14px;font-size:13.5px;line-height:1.55;color:#111827;">${greetingHtml}</p>
          ${customBodyHtml}

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#FDF2F5" style="width:100%;background-color:#FDF2F5;border:1px solid #F3C6D0;border-radius:10px;margin-bottom:16px;">
            <tr>
              <td style="padding:12px 14px;font-size:12px;color:#4B5563;line-height:1.6;">
                <strong style="color:#6B1228;">Business:</strong> ${antiAutolinkHtml(d.business_name, "#111827")} &nbsp;|&nbsp;
                <strong style="color:#6B1228;">Invoice Date:</strong> ${antiAutolinkHtml(d.invoice_date, "#111827")} &nbsp;|&nbsp;
                <strong style="color:#6B1228;">Due Date:</strong> ${antiAutolinkHtml(d.due_date, "#111827")}
                ${latestTx ? `<br /><strong style="color:#6B1228;">Latest Payment:</strong> ${antiAutolinkHtml(latestTx.method, "#111827")} (UTR: <code style="color:#111827;">${escapeEmailHtml(latestTx.utr_ref)}</code>)` : ""}
              </td>
            </tr>
          </table>

          <div style="background-color:#6B1228;color:#FFFFFF;padding:8px 12px;font-size:11px;font-weight:800;letter-spacing:0.6px;border-radius:8px 8px 0 0;">SERVICE DETAILS</div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;font-size:12px;margin-bottom:16px;border:1px solid #F3C6D0;width:100%;">
            <thead>
              <tr style="background-color:#FDF2F5;color:#6B1228;text-align:left;">
                <th style="padding:8px 10px;">#</th>
                <th style="padding:8px 10px;">SERVICE</th>
                <th style="padding:8px 10px;">DESCRIPTION</th>
                <th style="padding:8px 10px;text-align:right;">QTY</th>
                <th style="padding:8px 10px;text-align:right;">RATE</th>
                <th style="padding:8px 10px;text-align:right;">AMOUNT</th>
              </tr>
            </thead>
            <tbody>${itemRowsHtml}</tbody>
          </table>

          <div style="background-color:#6B1228;color:#FFFFFF;padding:8px 12px;font-size:11px;font-weight:800;letter-spacing:0.6px;border-radius:8px 8px 0 0;">PAYMENT &amp; TRANSACTION HISTORY</div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;font-size:12px;margin-bottom:16px;border:1px solid #F3C6D0;width:100%;">
            <thead>
              <tr style="background-color:#FDF2F5;color:#6B1228;text-align:left;">
                <th style="padding:8px 10px;">#</th>
                <th style="padding:8px 10px;">DATE</th>
                <th style="padding:8px 10px;">METHOD</th>
                <th style="padding:8px 10px;">UTR / REF</th>
                <th style="padding:8px 10px;text-align:right;">RECEIVED</th>
                <th style="padding:8px 10px;text-align:center;">STATUS</th>
              </tr>
            </thead>
            <tbody>${paymentRowsHtml}</tbody>
          </table>

          ${
            isAdvance
              ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#FDF2F5" style="width:100%;background-color:#FDF2F5;border:1.5px solid #6B1228;border-radius:12px;margin-bottom:14px;">
                  <tr>
                    <td valign="top" style="padding:14px 16px;font-size:13px;">
                      <p style="margin:0 0 6px;font-size:11px;font-weight:800;letter-spacing:0.6px;color:#6B1228;text-transform:uppercase;">50% Advance Payment Breakdown</p>
                      <p style="margin:0 0 6px;color:#4B5563;">Total Project Value: <strong style="color:#111827;">${formatINR(d.total_amount)}</strong></p>
                      <p style="margin:0 0 6px;color:#6B1228;font-size:14.5px;"><strong>50% Advance Payable Now: ${formatINR(advanceAmount)}</strong></p>
                      <p style="margin:0 0 10px;color:#4B5563;">Remaining Balance: <strong style="color:#111827;">${formatINR(remainingAfterAdvance)}</strong></p>
                      <div style="background-color:#FFFFFF;border:1px solid #F3C6D0;border-radius:8px;padding:9px 11px;font-size:12px;color:#111827;">
                        <strong>UPI ID:</strong> <code style="color:#6B1228;font-weight:800;">${escapeEmailHtml(upiVpa)}</code><br />
                        <strong>Number:</strong> ${antiAutolinkHtml("9079368240", "#111827")} &nbsp;|&nbsp; <strong>Name:</strong> Tarun Singh
                      </div>
                    </td>
                    <td width="136" align="center" valign="middle" style="padding:14px 14px 14px 4px;">
                      <img src="${escapeEmailHtml(qrImageUrl)}" alt="Scan to Pay via UPI" width="120" height="120" style="border:1px solid #F3C6D0;border-radius:8px;background:#FFFFFF;padding:4px;display:block;margin:0 auto;" />
                      <span style="display:block;margin-top:4px;font-size:10px;font-weight:700;color:#6B1228;">Scan &amp; Pay ${formatINR(advanceAmount)}</span>
                    </td>
                  </tr>
                </table>`
              : `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#FDF2F5" style="width:100%;background-color:#FDF2F5;border:1px solid #F3C6D0;border-radius:10px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:13px;line-height:1.65;">
                      <p style="margin:0 0 4px;color:#4B5563;">Original Service Value: <strong style="color:#111827;">${formatINR(d.subtotal)}</strong></p>
                      <p style="margin:0 0 4px;color:#4B5563;">GST (${d.gst_rate === 0 ? "0% / Exempt" : `${d.gst_rate}%`}): <strong style="color:#111827;">${formatINR(d.gst_amount)}</strong></p>
                      <p style="margin:0 0 4px;color:#111827;">Total Invoice Value: <strong>${formatINR(d.total_amount)}</strong></p>
                      <p style="margin:0 0 4px;color:#047857;">Total Paid to Date: <strong>${formatINR(paidToDate)}</strong></p>
                      <p style="margin:0;color:#6B1228;">Remaining Balance Due: <strong>${formatINR(balanceDue)}</strong></p>
                    </td>
                  </tr>
                </table>`
          }

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:16px;">
            <tr>
              <td>
                <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td bgcolor="#6B1228" style="background-color:#6B1228;border-radius:9px;">
                      <a href="${escapeEmailHtml(pdfViewUrl)}" target="_blank" style="display:inline-block;padding:10px 16px;font-size:12px;font-weight:800;color:#FFFFFF;text-decoration:none;border-radius:9px;">View / Download PDF Invoice</a>
                    </td>
                    ${
                      upiAmount > 0
                        ? `<td width="10">&nbsp;</td>
                           <td bgcolor="#8B1E3F" style="background-color:#8B1E3F;border-radius:9px;">
                             <a href="${escapeEmailHtml(upiLink)}" style="display:inline-block;padding:10px 16px;font-size:12px;font-weight:800;color:#FDF2F5;text-decoration:none;border-radius:9px;">Pay ${formatINR(upiAmount)} via UPI</a>
                           </td>`
                        : ""
                    }
                  </tr>
                </table>
              </td>
            </tr>
          </table>

          <p style="margin:14px 0 0;font-size:12px;color:#4B5563;">
            Warm regards,<br />
            <strong style="color:#6B1228;">${antiAutolinkHtml(s.founder_name, "#6B1228")}</strong> &mdash; Founder, ${antiAutolinkHtml(s.company_name, "#4B5563")}
          </p>
        </td>
      </tr>
    `,
  });

  const plainText = [
    `Namaste ${d.client_name} ji,`,
    ``,
    isAdvance
      ? `50% Advance Payment Request for ${d.business_name} (${d.invoice_number}):`
      : `Official Invoice ${d.invoice_number} for ${d.business_name}:`,
    `Total Invoice Value: ${formatINR(d.total_amount)}`,
    isAdvance
      ? `50% Advance Payable Now: ${formatINR(advanceAmount)} | Remaining: ${formatINR(remainingAfterAdvance)}`
      : `Total Paid: ${formatINR(paidToDate)} | Remaining Balance Due: ${formatINR(balanceDue)}`,
    `UPI ID: ${upiVpa} (Name: ${s.founder_name})`,
    `View / Print PDF Invoice: ${pdfViewUrl}`,
    ``,
    `— ${s.founder_name} | ${s.company_name} (${s.company_website})`,
  ].join("\n");

  const resendResult = await sendResendTransactionalEmail({
    to: toEmail,
    subject,
    html,
    text: plainText,
    category: "billing",
    replyTo: "billing@tkwebsolutions.in",
    attachments: [
      {
        filename: `${sanitizeText(d.invoice_number, 60).replace(/[^A-Za-z0-9._-]/g, "_")}.pdf`,
        content: Buffer.from(pdfBytes).toString("base64"),
      },
    ],
  });

  if (!resendResult.ok) {
    return NextResponse.json(
      { error: resendResult.error || "Resend failed to deliver invoice email." },
      { status: 502 }
    );
  }
  const resendJson = { id: resendResult.id || undefined };

  const nowIso = new Date().toISOString();
  const attachmentName = `${sanitizeText(d.invoice_number, 60).replace(/[^A-Za-z0-9._-]/g, "_")}.pdf`;

  await recordCommunicationLog({
    sender_name: auth.session.name,
    sender_role: auth.session.role,
    sender_email: auth.session.email,
    sender_session_id: buildSessionAuditId(auth.session),
    recipients: [
      {
        name: d.client_name,
        role: d.business_name,
        email: toEmail,
        phone: d.client_phone || null,
        status: "sent",
        detail: `Resend ID: ${resendJson.id || "ok"}`,
      },
    ],
    channel: "email",
    category: isAdvance ? "offer" : "update",
    priority: isAdvance || d.reminder_only ? "high" : "normal",
    audience: "client_shareable",
    subject,
    full_message: plainText,
    attachment_filename: attachmentName,
    delivery_status: "sent",
    provider_ref: resendJson.id || null,
    deep_link: "/billing",
    source_type: "invoice",
    source_id: d.invoice_id || d.invoice_number,
    sent_at: nowIso,
  });

  await mutateLocalOrSupabase(
    async (sb) => {
      if (d.invoice_id) {
        await sb.from("invoices").update({ pdf_emailed_at: nowIso }).eq("id", d.invoice_id);
      } else {
        await sb
          .from("invoices")
          .update({ pdf_emailed_at: nowIso })
          .eq("invoice_number", d.invoice_number);
      }
      return true;
    },
    (localDb) => {
      const rec = localDb.invoices.find(
        (i) => (d.invoice_id && i.id === d.invoice_id) || i.invoice_number === d.invoice_number
      );
      if (rec) rec.pdf_emailed_at = nowIso;
      return true;
    }
  );

  try {
    await recordAuditLog({
      actor: auth.session.name,
      action: isAdvance
        ? "ADVANCE_REQUEST_EMAIL_SENT"
        : d.reminder_only
          ? "PAYMENT_REMINDER_EMAIL_SENT"
          : "INVOICE_EMAIL_SENT",
      target: `${sanitizeText(d.invoice_number, 60)} -> ${toEmail}`,
      new_value: isAdvance
        ? `50% Advance=${formatINR(advanceAmount)}, Remaining=${formatINR(remainingAfterAdvance)}, PDF attached, pdf_emailed_at=${nowIso}, ResendID=${resendJson.id || "ok"}`
        : `Paid=${formatINR(paidToDate)}, Due=${formatINR(balanceDue)}, PDF attached, pdf_emailed_at=${nowIso}, ResendID=${resendJson.id || "ok"}`,
      ip_address: getClientIp(req.headers),
    });
  } catch (auditErr) {
    console.error("[SEND_EMAIL_AUDIT_ERROR]", auditErr);
  }

  return NextResponse.json({
    ok: true,
    id: resendJson.id || null,
    to: toEmail,
    pdfUrl: pdfViewUrl,
    pdf_emailed_at: nowIso,
  });
}
