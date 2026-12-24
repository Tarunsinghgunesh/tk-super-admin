import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { ShareableInvoicePayload } from "@/lib/invoiceToken";
import { Agreement, AppSettings, Invoice, TeamAgreement } from "@/types/vault";

export interface PdfBrandAssets {
  signaturePng?: Uint8Array | Buffer | null;
  logoPng?: Uint8Array | Buffer | null;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 42;
const CONTENT_W = A4_WIDTH - MARGIN_X * 2;

const C_MAROON_DARK = rgb(0.431, 0.078, 0.173); // #6E142C
const C_MAROON = rgb(0.545, 0.118, 0.247); // #8B1E3F
const C_PINK_BG = rgb(1.0, 0.945, 0.953); // #FFF1F3
const C_PINK_BORDER = rgb(0.953, 0.776, 0.816); // #F3C6D0
const C_INK = rgb(0.122, 0.09, 0.102); // #1F171A
const C_MUTED = rgb(0.369, 0.29, 0.318); // #5E4A51
const C_WHITE = rgb(1, 1, 1);
const C_GREEN = rgb(0.016, 0.471, 0.341); // #047857

export function toPdfSafeText(input: unknown): string {
  return String(input ?? "")
    .replace(/₹/g, "Rs. ")
    .replace(/—|–/g, "-")
    .replace(/→/g, "->")
    .replace(/•/g, "*")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\n\r\t]/g, " ")
    .replace(/[ \t]+/g, " ");
}

function formatPdfINR(v: number): string {
  return `Rs. ${Math.round(Number(v) || 0).toLocaleString("en-IN")}`;
}

function wrapParagraph(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = toPdfSafeText(text).replace(/\r/g, "");
  const paragraphs = safe.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, size) <= maxWidth) {
          current = word;
        } else {
          // Hard split long token
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

class PdfCursor {
  doc: PDFDocument;
  page: PDFPage;
  y: number;
  fontRegular: PDFFont;
  fontBold: PDFFont;
  fontMono: PDFFont;
  settings: AppSettings;

  constructor(
    doc: PDFDocument,
    page: PDFPage,
    y: number,
    fontRegular: PDFFont,
    fontBold: PDFFont,
    fontMono: PDFFont,
    settings: AppSettings
  ) {
    this.doc = doc;
    this.page = page;
    this.y = y;
    this.fontRegular = fontRegular;
    this.fontBold = fontBold;
    this.fontMono = fontMono;
    this.settings = settings;
  }

  ensureSpace(neededHeight: number) {
    if (this.y - neededHeight >= 56) return;
    this.drawPageFooter();
    this.page = this.doc.addPage([A4_WIDTH, A4_HEIGHT]);
    this.y = A4_HEIGHT - 46;
  }

  drawPageFooter() {
    const pages = this.doc.getPages();
    const pageNum = pages.length;
    this.page.drawLine({
      start: { x: MARGIN_X, y: 38 },
      end: { x: A4_WIDTH - MARGIN_X, y: 38 },
      thickness: 0.7,
      color: C_PINK_BORDER,
    });
    this.page.drawText(
      toPdfSafeText(
        `${this.settings.company_name} | ${this.settings.company_website} | ${this.settings.company_phone} | ${this.settings.company_email}`
      ),
      { x: MARGIN_X, y: 24, size: 8, font: this.fontRegular, color: C_MUTED }
    );
    const pgLabel = `Page ${pageNum}`;
    const w = this.fontBold.widthOfTextAtSize(pgLabel, 8);
    this.page.drawText(pgLabel, {
      x: A4_WIDTH - MARGIN_X - w,
      y: 24,
      size: 8,
      font: this.fontBold,
      color: C_MAROON,
    });
  }

  drawSectionTitle(title: string) {
    this.ensureSpace(28);
    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.y - 18,
      width: CONTENT_W,
      height: 18,
      color: C_MAROON,
    });
    this.page.drawText(toPdfSafeText(title).toUpperCase(), {
      x: MARGIN_X + 10,
      y: this.y - 13,
      size: 9,
      font: this.fontBold,
      color: C_WHITE,
    });
    this.y -= 26;
  }

  drawParagraphs(text: string, size = 9.5, indent = 0, color = C_INK) {
    const lines = wrapParagraph(text, this.fontRegular, size, CONTENT_W - indent * 2);
    const lineH = size + 4.5;
    for (const line of lines) {
      this.ensureSpace(lineH + 4);
      if (line) {
        this.page.drawText(line, {
          x: MARGIN_X + indent,
          y: this.y,
          size,
          font: this.fontRegular,
          color,
        });
      }
      this.y -= line ? lineH : lineH * 0.6;
    }
    this.y -= 4;
  }

  drawBullets(items: string[], size = 9.5) {
    const lineH = size + 4.5;
    for (const item of items) {
      const wrapped = wrapParagraph(item, this.fontRegular, size, CONTENT_W - 18);
      for (let i = 0; i < wrapped.length; i++) {
        this.ensureSpace(lineH + 4);
        if (i === 0) {
          this.page.drawText("*", {
            x: MARGIN_X + 4,
            y: this.y,
            size,
            font: this.fontBold,
            color: C_MAROON,
          });
        }
        if (wrapped[i]) {
          this.page.drawText(wrapped[i], {
            x: MARGIN_X + 16,
            y: this.y,
            size,
            font: this.fontRegular,
            color: C_INK,
          });
        }
        this.y -= lineH;
      }
      this.y -= 2;
    }
    this.y -= 4;
  }
}

async function createBaseCursor(
  settings: AppSettings,
  assets: PdfBrandAssets | undefined,
  badgeText: string,
  docNumber: string,
  subtitleRight: string
): Promise<{ cursor: PdfCursor; signatureImg: PDFImage | null; logoImg: PDFImage | null }> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await doc.embedFont(StandardFonts.CourierBold);

  let signatureImg: PDFImage | null = null;
  let logoImg: PDFImage | null = null;
  if (assets?.signaturePng) {
    try {
      signatureImg = await doc.embedPng(assets.signaturePng);
    } catch {
      signatureImg = null;
    }
  }
  if (assets?.logoPng) {
    try {
      logoImg = await doc.embedPng(assets.logoPng);
    } catch {
      logoImg = null;
    }
  }

  // Branded Top Banner
  const headerH = 82;
  page.drawRectangle({
    x: MARGIN_X,
    y: A4_HEIGHT - 34 - headerH,
    width: CONTENT_W,
    height: headerH,
    color: C_MAROON_DARK,
    borderColor: C_MAROON,
    borderWidth: 1,
  });

  const logoOffset = logoImg ? 52 : 0;
  if (logoImg) {
    page.drawImage(logoImg, {
      x: MARGIN_X + 14,
      y: A4_HEIGHT - 34 - headerH + 19,
      width: 42,
      height: 42,
    });
  }

  page.drawText(toPdfSafeText(settings.company_name.toUpperCase()), {
    x: MARGIN_X + 14 + logoOffset,
    y: A4_HEIGHT - 60,
    size: 15,
    font: fontBold,
    color: C_WHITE,
  });
  page.drawText(toPdfSafeText('"From Dreams.... to Digital Reality."'), {
    x: MARGIN_X + 14 + logoOffset,
    y: A4_HEIGHT - 76,
    size: 9,
    font: fontRegular,
    color: rgb(0.992, 0.886, 0.906),
  });
  page.drawText(toPdfSafeText(`${settings.company_address} | ${settings.company_phone}`), {
    x: MARGIN_X + 14 + logoOffset,
    y: A4_HEIGHT - 92,
    size: 8,
    font: fontRegular,
    color: rgb(0.992, 0.886, 0.906),
  });

  // Right side header
  const badgeSafe = toPdfSafeText(badgeText);
  const badgeW = fontBold.widthOfTextAtSize(badgeSafe, 8);
  page.drawText(badgeSafe, {
    x: A4_WIDTH - MARGIN_X - 14 - badgeW,
    y: A4_HEIGHT - 56,
    size: 8,
    font: fontBold,
    color: rgb(0.992, 0.886, 0.906),
  });
  const docSafe = toPdfSafeText(docNumber);
  const docW = fontMono.widthOfTextAtSize(docSafe, 13);
  page.drawText(docSafe, {
    x: A4_WIDTH - MARGIN_X - 14 - docW,
    y: A4_HEIGHT - 74,
    size: 13,
    font: fontMono,
    color: C_WHITE,
  });
  const subSafe = toPdfSafeText(subtitleRight);
  const subW = fontRegular.widthOfTextAtSize(subSafe, 8.5);
  page.drawText(subSafe, {
    x: A4_WIDTH - MARGIN_X - 14 - subW,
    y: A4_HEIGHT - 90,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.992, 0.886, 0.906),
  });

  const cursor = new PdfCursor(
    doc,
    page,
    A4_HEIGHT - 34 - headerH - 18,
    fontRegular,
    fontBold,
    fontMono,
    settings
  );
  return { cursor, signatureImg, logoImg };
}

function drawSignatureAndStampBlock(
  cursor: PdfCursor,
  settings: AppSettings,
  signatureImg: PDFImage | null,
  rightPartyName: string,
  rightPartySubtitle: string,
  preparedBy?: string,
  acknowledgedAt?: string | null
) {
  cursor.ensureSpace(125);
  const baseY = cursor.y - 86;

  cursor.page.drawLine({
    start: { x: MARGIN_X, y: cursor.y - 6 },
    end: { x: A4_WIDTH - MARGIN_X, y: cursor.y - 6 },
    thickness: 0.8,
    color: C_PINK_BORDER,
  });

  // Tarun signature image
  if (signatureImg) {
    const dims = signatureImg.scaleToFit(115, 38);
    cursor.page.drawImage(signatureImg, {
      x: MARGIN_X,
      y: baseY + 34,
      width: dims.width,
      height: dims.height,
    });
  } else {
    cursor.page.drawText(toPdfSafeText(settings.founder_name), {
      x: MARGIN_X,
      y: baseY + 42,
      size: 13,
      font: cursor.fontBold,
      color: C_MAROON_DARK,
    });
  }

  cursor.page.drawText(toPdfSafeText(settings.founder_name), {
    x: MARGIN_X,
    y: baseY + 20,
    size: 10.5,
    font: cursor.fontBold,
    color: C_MAROON_DARK,
  });
  cursor.page.drawText(
    toPdfSafeText(`Founder, ${settings.company_name} (${settings.gst_udyam_note})`),
    {
      x: MARGIN_X,
      y: baseY + 8,
      size: 8,
      font: cursor.fontRegular,
      color: C_MUTED,
    }
  );
  if (preparedBy) {
    cursor.page.drawText(toPdfSafeText(`Prepared By: ${preparedBy}`), {
      x: MARGIN_X,
      y: baseY - 4,
      size: 8,
      font: cursor.fontBold,
      color: C_MAROON,
    });
  }

  // TK Web Solutions Vector Stamp
  const cx = MARGIN_X + 240;
  const cy = baseY + 34;
  cursor.page.drawCircle({
    x: cx,
    y: cy,
    size: 28,
    borderColor: C_MAROON,
    borderWidth: 1.8,
    color: C_PINK_BG,
  });
  cursor.page.drawCircle({
    x: cx,
    y: cy,
    size: 22,
    borderColor: C_MAROON,
    borderWidth: 0.7,
  });
  cursor.page.drawText("TK", {
    x: cx - 9,
    y: cy + 2,
    size: 11,
    font: cursor.fontBold,
    color: C_MAROON_DARK,
  });
  cursor.page.drawText("VERIFIED", {
    x: cx - 15,
    y: cy - 8,
    size: 6,
    font: cursor.fontBold,
    color: C_MAROON,
  });
  cursor.page.drawText("BHARATPUR", {
    x: cx - 16,
    y: cy - 20,
    size: 5,
    font: cursor.fontBold,
    color: C_MAROON,
  });

  // Counterparty Signature / Acceptance
  const rName = toPdfSafeText(rightPartyName);
  const rNameW = cursor.fontBold.widthOfTextAtSize(rName, 10.5);
  cursor.page.drawText(rName, {
    x: A4_WIDTH - MARGIN_X - rNameW,
    y: baseY + 20,
    size: 10.5,
    font: cursor.fontBold,
    color: C_INK,
  });
  const rSub = toPdfSafeText(rightPartySubtitle);
  const rSubW = cursor.fontRegular.widthOfTextAtSize(rSub, 8);
  cursor.page.drawText(rSub, {
    x: A4_WIDTH - MARGIN_X - rSubW,
    y: baseY + 8,
    size: 8,
    font: cursor.fontRegular,
    color: C_MUTED,
  });
  if (acknowledgedAt) {
    const ackTxt = toPdfSafeText(`Accepted: ${acknowledgedAt.slice(0, 10)}`);
    const ackW = cursor.fontBold.widthOfTextAtSize(ackTxt, 8);
    cursor.page.drawText(ackTxt, {
      x: A4_WIDTH - MARGIN_X - ackW,
      y: baseY - 4,
      size: 8,
      font: cursor.fontBold,
      color: C_GREEN,
    });
  }

  cursor.y = baseY - 18;
}

export async function generateTeamAgreementPdf(
  agr: TeamAgreement,
  settings: AppSettings,
  assets?: PdfBrandAssets
): Promise<Uint8Array> {
  const { cursor, signatureImg } = await createBaseCursor(
    settings,
    assets,
    "INTERNAL TEAM AGREEMENT",
    agr.agreement_number,
    `Effective: ${agr.effective_date} | Status: ${agr.status.toUpperCase()}`
  );

  // Intro box
  cursor.ensureSpace(74);
  cursor.page.drawRectangle({
    x: MARGIN_X,
    y: cursor.y - 62,
    width: CONTENT_W,
    height: 62,
    color: C_PINK_BG,
    borderColor: C_PINK_BORDER,
    borderWidth: 1,
  });
  cursor.page.drawText(toPdfSafeText(agr.title), {
    x: MARGIN_X + 12,
    y: cursor.y - 18,
    size: 11.5,
    font: cursor.fontBold,
    color: C_MAROON_DARK,
  });
  cursor.page.drawText(
    toPdfSafeText(`Member: ${agr.member_name} (${agr.member_role_label})`),
    { x: MARGIN_X + 12, y: cursor.y - 34, size: 9.5, font: cursor.fontBold, color: C_INK }
  );
  cursor.page.drawText(
    toPdfSafeText(`Official Email: ${agr.member_email} | Entity: ${settings.company_name}`),
    { x: MARGIN_X + 12, y: cursor.y - 49, size: 8.5, font: cursor.fontRegular, color: C_MUTED }
  );
  cursor.y -= 76;

  if (agr.payout_notes) {
    cursor.drawSectionTitle("Compensation & Agency-First Payout Policy");
    cursor.drawParagraphs(agr.payout_notes, 9.5, 4, C_MAROON_DARK);
  }

  if (agr.clauses && agr.clauses.length > 0) {
    cursor.drawSectionTitle("Role Responsibilities & Operational Scope");
    cursor.drawBullets(agr.clauses, 9.5);
  }

  cursor.drawSectionTitle("Terms, Confidentiality, IP, Petrol Log & Notice Period");
  cursor.drawParagraphs(agr.terms, 9, 2, C_INK);

  drawSignatureAndStampBlock(
    cursor,
    settings,
    signatureImg,
    agr.member_name,
    `${agr.member_role_label}`,
    agr.prepared_by || `${settings.founder_name}, Founder & Super Admin`,
    agr.acknowledged_at
  );

  cursor.drawPageFooter();
  return cursor.doc.save();
}

export async function generateClientAgreementPdf(
  agr: Agreement,
  settings: AppSettings,
  assets?: PdfBrandAssets
): Promise<Uint8Array> {
  const { cursor, signatureImg } = await createBaseCursor(
    settings,
    assets,
    "OFFICIAL SERVICE AGREEMENT",
    agr.agreement_number,
    `Effective: ${agr.effective_date} | Status: ${agr.status.toUpperCase()}`
  );

  cursor.ensureSpace(72);
  cursor.page.drawRectangle({
    x: MARGIN_X,
    y: cursor.y - 60,
    width: CONTENT_W,
    height: 60,
    color: C_PINK_BG,
    borderColor: C_PINK_BORDER,
    borderWidth: 1,
  });
  cursor.page.drawText(toPdfSafeText(agr.title), {
    x: MARGIN_X + 12,
    y: cursor.y - 18,
    size: 11.5,
    font: cursor.fontBold,
    color: C_MAROON_DARK,
  });
  cursor.page.drawText(
    toPdfSafeText(`Client: ${agr.business_name} (Rep: ${agr.client_name})`),
    { x: MARGIN_X + 12, y: cursor.y - 34, size: 9.5, font: cursor.fontBold, color: C_INK }
  );
  cursor.page.drawText(
    toPdfSafeText(
      `Contract Value: ${agr.contract_value > 0 ? formatPdfINR(agr.contract_value) : "Commission SaaS"} | Validity: ${agr.effective_date} -> ${agr.end_date || "Ongoing"}`
    ),
    { x: MARGIN_X + 12, y: cursor.y - 49, size: 8.5, font: cursor.fontRegular, color: C_MUTED }
  );
  cursor.y -= 74;

  cursor.drawSectionTitle("Scope of Deliverables");
  cursor.drawBullets(agr.scope_items, 9.5);

  cursor.drawSectionTitle("Terms, Payment Milestones & Agency-First Settlement");
  cursor.drawParagraphs(agr.terms, 9, 2, C_INK);

  drawSignatureAndStampBlock(
    cursor,
    settings,
    signatureImg,
    agr.client_name,
    `Client Authorized Signature (${agr.business_name})`,
    agr.prepared_by
  );

  cursor.drawPageFooter();
  return cursor.doc.save();
}

export async function generateClientInvoicePdf(
  inv: ShareableInvoicePayload | Invoice,
  settings: AppSettings,
  assets?: PdfBrandAssets
): Promise<Uint8Array> {
  const paid = (inv.payments || [])
    .filter((p) => p.status === "SUCCESS")
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const due = Math.max(0, Number(inv.total_amount) - paid);
  const statusLabel =
    due <= 0 && inv.total_amount > 0 ? "PAID" : paid > 0 ? "PARTIALLY PAID" : "UNPAID";

  const { cursor, signatureImg } = await createBaseCursor(
    settings,
    assets,
    `INVOICE (${statusLabel})`,
    inv.invoice_number,
    `Date: ${inv.invoice_date} | Due: ${inv.due_date}`
  );

  // Client + Payment Summary Boxes
  cursor.ensureSpace(78);
  const boxW = (CONTENT_W - 12) / 2;
  cursor.page.drawRectangle({
    x: MARGIN_X,
    y: cursor.y - 66,
    width: boxW,
    height: 66,
    color: C_PINK_BG,
    borderColor: C_PINK_BORDER,
    borderWidth: 1,
  });
  cursor.page.drawText("BILL TO", {
    x: MARGIN_X + 10,
    y: cursor.y - 14,
    size: 8,
    font: cursor.fontBold,
    color: C_MAROON,
  });
  cursor.page.drawText(toPdfSafeText(inv.client_name), {
    x: MARGIN_X + 10,
    y: cursor.y - 28,
    size: 10.5,
    font: cursor.fontBold,
    color: C_INK,
  });
  cursor.page.drawText(toPdfSafeText(inv.business_name), {
    x: MARGIN_X + 10,
    y: cursor.y - 41,
    size: 8.5,
    font: cursor.fontRegular,
    color: C_MUTED,
  });
  cursor.page.drawText(
    toPdfSafeText(`${inv.client_phone || ""} ${inv.client_email ? "| " + inv.client_email : ""}`),
    { x: MARGIN_X + 10, y: cursor.y - 54, size: 8, font: cursor.fontRegular, color: C_MUTED }
  );

  const rightX = MARGIN_X + boxW + 12;
  cursor.page.drawRectangle({
    x: rightX,
    y: cursor.y - 66,
    width: boxW,
    height: 66,
    color: C_PINK_BG,
    borderColor: C_PINK_BORDER,
    borderWidth: 1,
  });
  cursor.page.drawText("PAYMENT SUMMARY", {
    x: rightX + 10,
    y: cursor.y - 14,
    size: 8,
    font: cursor.fontBold,
    color: C_MAROON,
  });
  cursor.page.drawText(toPdfSafeText(`Total: ${formatPdfINR(inv.total_amount)}`), {
    x: rightX + 10,
    y: cursor.y - 28,
    size: 10,
    font: cursor.fontBold,
    color: C_INK,
  });
  cursor.page.drawText(toPdfSafeText(`Paid: ${formatPdfINR(paid)}`), {
    x: rightX + 10,
    y: cursor.y - 41,
    size: 9,
    font: cursor.fontBold,
    color: C_GREEN,
  });
  cursor.page.drawText(toPdfSafeText(`Balance Due: ${formatPdfINR(due)}`), {
    x: rightX + 10,
    y: cursor.y - 54,
    size: 9,
    font: cursor.fontBold,
    color: C_MAROON,
  });

  cursor.y -= 82;

  cursor.drawSectionTitle("Service Line Items");
  for (let i = 0; i < inv.items.length; i++) {
    const it = inv.items[i];
    const lineTitle = `${i + 1}. ${it.service || it.description} (${it.qty} x ${formatPdfINR(it.rate)}) = ${formatPdfINR(it.amount)}`;
    cursor.ensureSpace(26);
    cursor.page.drawText(toPdfSafeText(lineTitle), {
      x: MARGIN_X + 4,
      y: cursor.y,
      size: 9.5,
      font: cursor.fontBold,
      color: C_INK,
    });
    cursor.y -= 13;
    if (it.description && it.description !== it.service) {
      cursor.drawParagraphs(it.description, 8.5, 14, C_MUTED);
    }
  }

  cursor.drawSectionTitle("Payment & Transaction History");
  if (!inv.payments || inv.payments.length === 0) {
    cursor.drawParagraphs("No payment transactions recorded yet.", 9, 4, C_MUTED);
  } else {
    cursor.drawBullets(
      inv.payments.map(
        (p) => `${p.date} | ${p.method} | UTR: ${p.utr_ref || "-"} | ${formatPdfINR(p.amount)} (${p.status})`
      ),
      9
    );
  }

  cursor.drawParagraphs(
    `UPI Payment ID: ${settings.default_upi_vpa} | GST (${inv.gst_rate === 0 ? "0% / Exempt" : `${inv.gst_rate}%`}): ${formatPdfINR(inv.gst_amount)} | ${"notes" in inv && inv.notes ? inv.notes : "Payable to TK Web Solutions"}`,
    9,
    0,
    C_MUTED
  );

  drawSignatureAndStampBlock(
    cursor,
    settings,
    signatureImg,
    inv.client_name,
    `Client (${inv.business_name})`,
    "prepared_by" in inv ? inv.prepared_by : undefined
  );

  cursor.drawPageFooter();
  return cursor.doc.save();
}

export async function generateNoticeSummaryPdf(
  params: {
    referenceNo: string;
    category: string;
    priority: string;
    audience: string;
    subject: string;
    body: string;
    senderName: string;
    recipientSummary: string;
    validUntil?: string | null;
    founderSeal: boolean;
    sealId?: string | null;
  },
  settings: AppSettings,
  assets?: PdfBrandAssets
): Promise<Uint8Array> {
  const { cursor, signatureImg } = await createBaseCursor(
    settings,
    assets,
    `TK ${params.category.toUpperCase()}`,
    params.referenceNo,
    `Priority: ${params.priority.toUpperCase()}${params.validUntil ? ` | Valid Until: ${params.validUntil}` : ""}`
  );

  cursor.drawSectionTitle(`${params.category} Notice & Dispatch Details`);
  cursor.drawParagraphs(
    `Subject: ${params.subject}\nAudience: ${params.audience.replace(/_/g, " ").toUpperCase()}\nPrepared By: ${params.senderName}\nRecipients: ${params.recipientSummary}${params.validUntil ? `\nValid Until: ${params.validUntil}` : ""}`,
    9.5,
    4,
    C_INK
  );

  cursor.drawSectionTitle("Full Notice / Timetable Content");
  cursor.drawParagraphs(params.body, 10, 4, C_INK);

  if (params.founderSeal) {
    drawSignatureAndStampBlock(
      cursor,
      settings,
      signatureImg,
      params.recipientSummary.split(",")[0] || "Recipient",
      `Verified Seal: ${params.sealId || "TK-SEAL-OFFICIAL"}`,
      `${params.senderName} | Founder Seal Applied`
    );
  }

  cursor.drawPageFooter();
  return cursor.doc.save();
}
