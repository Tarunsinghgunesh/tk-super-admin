import { ShareableInvoicePayload } from "@/lib/invoiceToken";
import { AppSettings } from "@/types/vault";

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

export function renderPrintableInvoiceHtml(
  inv: ShareableInvoicePayload,
  s: AppSettings,
  includeToolbar = true
): string {
  const paid = (inv.payments || [])
    .filter((p) => p.status === "SUCCESS")
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const due = Math.max(0, inv.total_amount - paid);
  const latest = inv.payments?.[inv.payments.length - 1];
  const pill =
    due <= 0 && inv.total_amount > 0
      ? { text: "PAID", bg: "#10b981" }
      : paid > 0
        ? { text: "PARTIALLY PAID", bg: "#f59e0b" }
        : { text: "UNPAID", bg: "#8B1E3F" };

  const itemRows = inv.items
    .map(
      (item, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(item.service || item.description)}</strong></td>
        <td class="muted">${escapeHtml(item.description)}</td>
        <td class="right">${item.qty}</td>
        <td class="right">${formatINR(item.rate)}</td>
        <td class="right"><strong>${formatINR(item.amount)}</strong></td>
      </tr>`
    )
    .join("");

  const payRows =
    inv.payments && inv.payments.length > 0
      ? inv.payments
          .map(
            (p, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td>${escapeHtml(p.date)}</td>
            <td>${escapeHtml(p.method)}</td>
            <td class="mono"><strong>${escapeHtml(p.utr_ref || "—")}</strong></td>
            <td class="right green"><strong>${formatINR(p.amount)}</strong></td>
            <td class="center"><span class="tx-pill">${escapeHtml(p.status)}</span></td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="6" class="center muted">No payment transactions recorded yet.</td></tr>`;

  const upiUri = `upi://pay?pa=${encodeURIComponent(s.default_upi_vpa)}&pn=${encodeURIComponent(s.company_name)}&am=${due}&cu=INR&tn=${encodeURIComponent(inv.invoice_number)}`;

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(inv.invoice_number)} — ${escapeHtml(s.company_name)}</title>
  <style>
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    @page { size: A4 portrait; margin: 10mm; }
    body { font-family: "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif; margin: 0; padding: 16px; background: #FFF1F3; color: #1F171A; }
    .toolbar { max-width: 820px; margin: 0 auto 12px; display: flex; justify-content: flex-end; gap: 8px; }
    .btn { background: #8B1E3F; color: #FFFFFF; border: none; border-radius: 10px; padding: 9px 16px; font-size: 12px; font-weight: 700; cursor: pointer; }
    .sheet { max-width: 820px; margin: 0 auto; background: #FFFFFF; border: 1px solid #F3C6D0; border-radius: 16px; overflow: hidden; box-shadow: 0 12px 30px rgba(110, 20, 44, 0.12); }
    .inner { padding: 26px; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding-bottom: 14px; border-bottom: 1px solid #F3C6D0; }
    .brand { font-size: 20px; font-weight: 800; color: #6E142C; margin: 0; text-transform: uppercase; }
    .tag { font-size: 12px; font-style: italic; color: #8B1E3F; margin: 3px 0 0; }
    .inv-title { font-size: 24px; font-weight: 800; color: #6E142C; margin: 0; text-align: right; }
    .inv-meta { font-size: 11px; color: #5E4A51; text-align: right; margin-top: 4px; line-height: 1.5; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 16px; }
    .box { background: #FFF1F3; border: 1px solid #F3C6D0; border-radius: 12px; padding: 14px; font-size: 12px; }
    .box-head { font-size: 10px; font-weight: 800; letter-spacing: 0.06em; color: #8B1E3F; text-transform: uppercase; margin: 0 0 6px; display: flex; justify-content: space-between; align-items: center; }
    .status-pill { color: #FFFFFF; padding: 3px 10px; border-radius: 999px; font-size: 10px; font-weight: 800; }
    .sec-bar { background: linear-gradient(90deg, #8B1E3F, #6E142C); color: #FFFFFF; padding: 7px 12px; font-size: 11px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; }
    .table-wrap { margin-top: 16px; border: 1px solid #F3C6D0; border-radius: 12px; overflow: hidden; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th { background: #FFF1F3; color: #6E142C; padding: 8px 10px; font-size: 10px; text-transform: uppercase; text-align: left; border-bottom: 1px solid #F3C6D0; }
    td { padding: 8px 10px; border-bottom: 1px solid #FFF1F3; }
    .right { text-align: right; }
    .center { text-align: center; }
    .muted { color: #5E4A51; }
    .mono { font-family: monospace; }
    .green { color: #047857; }
    .red { color: #8B1E3F; }
    .tx-pill { background: #ecfdf5; color: #047857; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 800; }
    .summary-row { display: flex; justify-content: space-between; margin: 4px 0; font-size: 12px; }
    .dark-pill { background: #6E142C; color: #FFFFFF; padding: 8px 12px; border-radius: 8px; display: flex; justify-content: space-between; font-weight: 800; font-size: 12px; margin-top: 8px; }
    .bottom-bar { background: #6E142C; color: #FDE2E7; padding: 10px 18px; font-size: 11px; text-align: center; }
    @media print {
      body { padding: 0; background: #FFFFFF; }
      .toolbar { display: none; }
      .sheet { box-shadow: none; border-radius: 0; }
    }
  </style>
</head>
<body>
  ${includeToolbar ? `<div class="toolbar"><button class="btn" onclick="window.print()">Print / Save as PDF</button></div>` : ""}
  <div class="sheet">
    <div class="inner">
      <div class="head">
        <div>
          <p class="brand">${escapeHtml(s.company_name)}</p>
          <p class="tag">"From Dreams.... to Digital Reality."</p>
        </div>
        <div>
          <p class="inv-title">INVOICE</p>
          <div class="inv-meta">
            <strong>Invoice No:</strong> ${escapeHtml(inv.invoice_number)}<br/>
            Invoice Date: ${escapeHtml(inv.invoice_date)}<br/>
            Due Date: ${escapeHtml(inv.due_date)}
          </div>
        </div>
      </div>

      <div class="grid2">
        <div class="box">
          <p class="box-head">CLIENT DETAILS</p>
          <div style="font-size:14px;font-weight:800;">${escapeHtml(inv.client_name)}</div>
          <div style="font-weight:600;color:#5E4A51;">${escapeHtml(inv.business_name)}</div>
          ${inv.client_phone ? `<div><strong>Phone:</strong> ${escapeHtml(inv.client_phone)}</div>` : ""}
          ${inv.client_email ? `<div><strong>Email:</strong> ${escapeHtml(inv.client_email)}</div>` : ""}
        </div>
        <div class="box">
          <div class="box-head">
            <span>PAYMENT PARTICULARS</span>
            <span class="status-pill" style="background:${pill.bg};">${pill.text}</span>
          </div>
          <div class="summary-row"><span class="muted">Method:</span><strong>${escapeHtml(latest?.method || "UPI / Bank Transfer")}</strong></div>
          <div class="summary-row"><span class="muted">UTR / Ref:</span><strong class="mono">${escapeHtml(latest?.utr_ref || "—")}</strong></div>
          <div class="summary-row"><span class="muted">UPI ID:</span><strong class="mono red">${escapeHtml(s.default_upi_vpa)}</strong></div>
          <div class="summary-row"><span class="muted">Lead ID:</span><strong class="mono">${escapeHtml(inv.lead_id || "—")}</strong></div>
        </div>
      </div>

      <div class="table-wrap">
        <div class="sec-bar">SERVICE DETAILS</div>
        <table>
          <thead><tr><th>#</th><th>SERVICE</th><th>DESCRIPTION</th><th class="right">QTY</th><th class="right">UNIT PRICE</th><th class="right">AMOUNT</th></tr></thead>
          <tbody>${itemRows}</tbody>
        </table>
      </div>

      <div class="table-wrap">
        <div class="sec-bar">PAYMENT &amp; TRANSACTION HISTORY</div>
        <table>
          <thead><tr><th>#</th><th>DATE</th><th>METHOD</th><th>UTR / REFERENCE NUMBER</th><th class="right">AMOUNT RECEIVED</th><th class="center">STATUS</th></tr></thead>
          <tbody>${payRows}</tbody>
        </table>
      </div>

      <div class="grid2">
        <div class="box">
          <p class="box-head">PAYMENT SUMMARY</p>
          <div class="summary-row"><span class="muted">Original Service Value:</span><strong>${formatINR(inv.subtotal)}</strong></div>
          <div class="summary-row"><span class="muted">GST (${inv.gst_rate === 0 ? "0% / Exempt" : `${inv.gst_rate}%`}):</span><span>${formatINR(inv.gst_amount)}</span></div>
          <div class="summary-row"><span><strong>Total Invoice Value:</strong></span><strong>${formatINR(inv.total_amount)}</strong></div>
          <div class="summary-row green"><span>Total Paid to Date:</span><strong>${formatINR(paid)}</strong></div>
          <div class="summary-row red"><span>Remaining Balance Due:</span><strong>${formatINR(due)}</strong></div>
          <div class="dark-pill"><span>Paid / Balance Due:</span><span>${formatINR(paid)} / ${formatINR(due)}</span></div>
        </div>
        <div class="box" style="display:flex;flex-direction:column;justify-content:center;">
          ${
            due > 0
              ? `<p class="box-head">SCAN / PAY VIA UPI</p>
                 <p style="margin:0 0 6px;font-weight:800;color:#6E142C;">Balance Due: ${formatINR(due)}</p>
                 <p style="margin:0 0 8px;font-size:11px;color:#5E4A51;">Pay via PhonePe / GPay / Paytm to <strong>${escapeHtml(s.default_upi_vpa)}</strong></p>
                 <a href="${escapeHtml(upiUri)}" style="display:inline-block;background:#8B1E3F;color:#fff;text-decoration:none;padding:7px 12px;border-radius:8px;font-size:11px;font-weight:700;text-align:center;">Open UPI App to Pay ${formatINR(due)}</a>`
              : `<p class="box-head">PAYMENT COMPLETED</p><p style="margin:0;color:#047857;font-weight:700;">Settled in full (${formatINR(inv.total_amount)}). Thank you!</p>`
          }
        </div>
      </div>

      <div class="grid2">
        <div class="box" style="font-size:10.5px;color:#5E4A51;">
          <p class="box-head">TERMS &amp; CONDITIONS</p>
          <ul style="margin:0;padding-left:16px;">
            <li>System generated &amp; verified under official ${escapeHtml(s.company_name)} records.</li>
            <li>${escapeHtml(inv.notes || "Thank you for your partnership!")}</li>
          </ul>
        </div>
        <div class="box" style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div style="font-weight:800;color:#6E142C;font-size:14px;">${escapeHtml(s.founder_name)}</div>
            <div style="font-size:11px;color:#5E4A51;">Founder • ${escapeHtml(s.company_name)}</div>
          </div>
          <div style="border:2px solid #8B1E3F;border-radius:999px;width:68px;height:68px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:9px;font-weight:800;color:#8B1E3F;background:#FFFFFF;">
            TK<br/>VERIFIED
          </div>
        </div>
      </div>
    </div>
    <div class="bottom-bar">
      Web: ${escapeHtml(s.company_website)} | Phone: ${escapeHtml(s.company_phone)} | Email: ${escapeHtml(s.company_email)} | Location: Bharatpur, Rajasthan
    </div>
  </div>
</body>
</html>`;
}
