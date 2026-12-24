import { PDFDocument, PDFFont, PDFImage, PDFPage, RGB, StandardFonts, rgb } from "pdf-lib";
import { ShareableInvoicePayload } from "@/lib/invoiceToken";
import {
  Agreement,
  AppSettings,
  FounderSealMeta,
  Invoice,
  TeamAgreement,
} from "@/types/vault";

export interface PdfBrandAssets {
  signaturePng?: Uint8Array | Buffer | null;
  logoPng?: Uint8Array | Buffer | null;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 42;
const CONTENT_W = A4_WIDTH - MARGIN_X * 2; // 511.28pt
const FOOTER_GUARD_Y = 58;

const C_MAROON_DARK = rgb(0.42, 0.071, 0.157); // #6B1228
const C_MAROON = rgb(0.545, 0.118, 0.247); // #8B1E3F
const C_PINK_BG = rgb(0.992, 0.949, 0.961); // #FDF2F5
const C_PINK_BORDER = rgb(0.953, 0.776, 0.816); // #F3C6D0
const C_PINK_TEXT = rgb(0.992, 0.886, 0.906); // #FDE2E7
const C_INK = rgb(0.067, 0.094, 0.153); // #111827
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
    .replace(/\u200B/g, "")
    .replace(/[^\x20-\x7E\n\r\t]/g, " ")
    .replace(/[ \t]+/g, " ");
}

function formatPdfINR(v: number): string {
  return `Rs. ${Math.round(Number(v) || 0).toLocaleString("en-IN")}`;
}

export function splitTextToSize(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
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
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth) {
              if (chunk) lines.push(chunk);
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
    if (this.y - neededHeight >= FOOTER_GUARD_Y) return;
    this.drawPageFooter();
    this.page = this.doc.addPage([A4_WIDTH, A4_HEIGHT]);
    this.y = A4_HEIGHT - 46;
  }

  drawPageFooter() {
    const pages = this.doc.getPages();
    const pageNum = pages.length;
    this.page.drawLine({
      start: { x: MARGIN_X, y: 40 },
      end: { x: A4_WIDTH - MARGIN_X, y: 40 },
      thickness: 0.75,
      color: C_PINK_BORDER,
    });
    const footerTxt = toPdfSafeText(
      `${this.settings.company_name} | ${this.settings.company_website} | ${this.settings.company_phone} | ${this.settings.company_email}`
    );
    const maxFooterW = CONTENT_W - 64;
    const footerLines = splitTextToSize(footerTxt, this.fontRegular, 7.5, maxFooterW);
    this.page.drawText(footerLines[0] || footerTxt, {
      x: MARGIN_X,
      y: 26,
      size: 7.5,
      font: this.fontRegular,
      color: C_MUTED,
    });
    const pgLabel = `Page ${pageNum}`;
    const w = this.fontBold.widthOfTextAtSize(pgLabel, 8);
    this.page.drawText(pgLabel, {
      x: A4_WIDTH - MARGIN_X - w,
      y: 26,
      size: 8,
      font: this.fontBold,
      color: C_MAROON_DARK,
    });
  }

  drawSectionTitle(title: string) {
    this.ensureSpace(32);
    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.y - 19,
      width: CONTENT_W,
      height: 19,
      color: C_MAROON_DARK,
    });
    this.page.drawText(toPdfSafeText(title).toUpperCase(), {
      x: MARGIN_X + 10,
      y: this.y - 13.5,
      size: 8.8,
      font: this.fontBold,
      color: C_WHITE,
    });
    this.y -= 28;
  }

  drawMetadataBox(
    rows: Array<[string, string]>,
    options?: { title?: string; bgColor?: RGB }
  ) {
    const padX = 12;
    const padY = 10;
    const labelW = 106;
    const valueW = CONTENT_W - padX * 2 - labelW - 10;
    const fontSize = 8.8;
    const lineH = 12.5;

    const measured = rows
      .filter(([, v]) => Boolean(String(v ?? "").trim()))
      .map(([k, v]) => {
        const valLines = splitTextToSize(v, this.fontRegular, fontSize, valueW);
        const safeLines = valLines.length > 0 ? valLines : [""];
        return {
          key: toPdfSafeText(k),
          lines: safeLines,
          height: safeLines.length * lineH + 5,
        };
      });

    const titleH = options?.title ? 16 : 0;
    const totalRowsH = measured.reduce((sum, r) => sum + r.height, 0);
    const boxH = padY * 2 + titleH + totalRowsH;

    this.ensureSpace(boxH + 10);

    const boxTop = this.y;
    const boxBottom = boxTop - boxH;
    this.page.drawRectangle({
      x: MARGIN_X,
      y: boxBottom,
      width: CONTENT_W,
      height: boxH,
      color: options?.bgColor || C_PINK_BG,
      borderColor: C_PINK_BORDER,
      borderWidth: 1,
    });

    let curY = boxTop - padY - 7;
    if (options?.title) {
      this.page.drawText(toPdfSafeText(options.title).toUpperCase(), {
        x: MARGIN_X + padX,
        y: curY,
        size: 8.2,
        font: this.fontBold,
        color: C_MAROON_DARK,
      });
      curY -= 16;
    }

    measured.forEach((row, idx) => {
      this.page.drawText(row.key, {
        x: MARGIN_X + padX,
        y: curY,
        size: fontSize,
        font: this.fontBold,
        color: C_MAROON_DARK,
      });
      row.lines.forEach((ln, lineIdx) => {
        if (ln) {
          this.page.drawText(ln, {
            x: MARGIN_X + padX + labelW + 10,
            y: curY - lineIdx * lineH,
            size: fontSize,
            font: this.fontRegular,
            color: C_INK,
          });
        }
      });
      curY -= row.height;
      if (idx < measured.length - 1) {
        this.page.drawLine({
          start: { x: MARGIN_X + padX, y: curY + 7 },
          end: { x: A4_WIDTH - MARGIN_X - padX, y: curY + 7 },
          thickness: 0.4,
          color: C_PINK_BORDER,
        });
      }
    });

    this.y = boxBottom - 14;
  }

  drawParagraphs(text: string, size = 9.5, indent = 0, color = C_INK) {
    const lines = splitTextToSize(text, this.fontRegular, size, CONTENT_W - indent * 2);
    const lineH = size + 4.8;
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
      this.y -= line ? lineH : lineH * 0.55;
    }
    this.y -= 4;
  }

  drawNoticeContentLines(text: string, size = 9.8) {
    const rawLines = toPdfSafeText(text).replace(/\r/g, "").split("\n");
    const lineH = size + 5;

    for (const raw of rawLines) {
      const line = raw.trim();
      if (!line) {
        this.y -= lineH * 0.55;
        continue;
      }

      const numberedMatch = line.match(/^(\d{1,2}\.)\s+(.*)$/);
      const bulletMatch = line.match(/^(\*|-)\s+(.*)$/);

      if (numberedMatch) {
        const prefix = numberedMatch[1];
        const rest = numberedMatch[2];
        const wrapped = splitTextToSize(rest, this.fontRegular, size, CONTENT_W - 28);
        for (let i = 0; i < wrapped.length; i++) {
          this.ensureSpace(lineH + 4);
          if (i === 0) {
            this.page.drawText(prefix, {
              x: MARGIN_X + 4,
              y: this.y,
              size,
              font: this.fontBold,
              color: C_MAROON_DARK,
            });
          }
          if (wrapped[i]) {
            this.page.drawText(wrapped[i], {
              x: MARGIN_X + 26,
              y: this.y,
              size,
              font: this.fontRegular,
              color: C_INK,
            });
          }
          this.y -= lineH;
        }
        this.y -= 2.5;
      } else if (bulletMatch) {
        const wrapped = splitTextToSize(bulletMatch[2], this.fontRegular, size, CONTENT_W - 20);
        for (let i = 0; i < wrapped.length; i++) {
          this.ensureSpace(lineH + 4);
          if (i === 0) {
            this.page.drawText("*", {
              x: MARGIN_X + 5,
              y: this.y,
              size,
              font: this.fontBold,
              color: C_MAROON_DARK,
            });
          }
          if (wrapped[i]) {
            this.page.drawText(wrapped[i], {
              x: MARGIN_X + 18,
              y: this.y,
              size,
              font: this.fontRegular,
              color: C_INK,
            });
          }
          this.y -= lineH;
        }
        this.y -= 2;
      } else {
        const wrapped = splitTextToSize(line, this.fontRegular, size, CONTENT_W - 8);
        for (const wLine of wrapped) {
          this.ensureSpace(lineH + 4);
          this.page.drawText(wLine, {
            x: MARGIN_X + 4,
            y: this.y,
            size,
            font: this.fontRegular,
            color: C_INK,
          });
          this.y -= lineH;
        }
        this.y -= 2;
      }
    }
    this.y -= 6;
  }

  drawBullets(items: string[], size = 9.5) {
    const lineH = size + 4.8;
    for (const item of items) {
      const wrapped = splitTextToSize(item, this.fontRegular, size, CONTENT_W - 20);
      for (let i = 0; i < wrapped.length; i++) {
        this.ensureSpace(lineH + 4);
        if (i === 0) {
          this.page.drawText("*", {
            x: MARGIN_X + 4,
            y: this.y,
            size,
            font: this.fontBold,
            color: C_MAROON_DARK,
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

  const headerH = 88;
  const headerBottom = A4_HEIGHT - 34 - headerH;
  page.drawRectangle({
    x: MARGIN_X,
    y: headerBottom,
    width: CONTENT_W,
    height: headerH,
    color: C_MAROON_DARK,
    borderColor: C_MAROON,
    borderWidth: 1,
  });

  const leftPad = 14;
  const logoDims = logoImg ? logoImg.scaleToFit(40, 40) : null;
  const logoOffset = logoDims ? logoDims.width + 12 : 0;
  if (logoImg && logoDims) {
    page.drawImage(logoImg, {
      x: MARGIN_X + leftPad,
      y: headerBottom + (headerH - logoDims.height) / 2,
      width: logoDims.width,
      height: logoDims.height,
    });
  }

  const leftMaxW = 290 - logoOffset;
  const compLines = splitTextToSize(settings.company_name.toUpperCase(), fontBold, 14, leftMaxW);
  page.drawText(compLines[0] || settings.company_name.toUpperCase(), {
    x: MARGIN_X + leftPad + logoOffset,
    y: A4_HEIGHT - 58,
    size: 14,
    font: fontBold,
    color: C_WHITE,
  });
  page.drawText(toPdfSafeText('"From Dreams.... to Digital Reality."'), {
    x: MARGIN_X + leftPad + logoOffset,
    y: A4_HEIGHT - 74,
    size: 8.8,
    font: fontRegular,
    color: C_PINK_TEXT,
  });
  const addrLines = splitTextToSize(
    `${settings.company_address} | ${settings.company_phone}`,
    fontRegular,
    7.8,
    leftMaxW
  );
  addrLines.slice(0, 2).forEach((ln, idx) => {
    page.drawText(ln, {
      x: MARGIN_X + leftPad + logoOffset,
      y: A4_HEIGHT - 89 - idx * 10,
      size: 7.8,
      font: fontRegular,
      color: C_PINK_TEXT,
    });
  });

  // Right side header (strictly capped to 188pt width so zero collision)
  const rightMaxW = 188;
  const badgeSafe = toPdfSafeText(badgeText);
  const badgeSize = fontBold.widthOfTextAtSize(badgeSafe, 8) <= rightMaxW ? 8 : 7;
  const badgeW = fontBold.widthOfTextAtSize(badgeSafe, badgeSize);
  page.drawText(badgeSafe, {
    x: A4_WIDTH - MARGIN_X - 14 - badgeW,
    y: A4_HEIGHT - 55,
    size: badgeSize,
    font: fontBold,
    color: C_PINK_TEXT,
  });

  const docSafe = toPdfSafeText(docNumber);
  const docSize =
    fontMono.widthOfTextAtSize(docSafe, 12) <= rightMaxW
      ? 12
      : fontMono.widthOfTextAtSize(docSafe, 10) <= rightMaxW
        ? 10
        : 8.5;
  const docW = fontMono.widthOfTextAtSize(docSafe, docSize);
  page.drawText(docSafe, {
    x: A4_WIDTH - MARGIN_X - 14 - docW,
    y: A4_HEIGHT - 73,
    size: docSize,
    font: fontMono,
    color: C_WHITE,
  });

  const subLines = splitTextToSize(subtitleRight, fontRegular, 8, rightMaxW);
  subLines.slice(0, 2).forEach((ln, idx) => {
    const w = fontRegular.widthOfTextAtSize(ln, 8);
    page.drawText(ln, {
      x: A4_WIDTH - MARGIN_X - 14 - w,
      y: A4_HEIGHT - 89 - idx * 10,
      size: 8,
      font: fontRegular,
      color: C_PINK_TEXT,
    });
  });

  const cursor = new PdfCursor(
    doc,
    page,
    headerBottom - 16,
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
  acknowledgedAt?: string | null,
  sealMeta?: FounderSealMeta | null,
  dispatchedAtIst?: string
) {
  // Strict 3-column non-overlapping layout across CONTENT_W (511.28pt):
  // Left (Founder Sign + Wrapped Udyam/Address): width 204pt -> x: 42..246
  // Center (Circular Stamp): cx = 297.6pt (radius 27pt -> x: 270.6..324.6, 24pt clear margin each side)
  // Right (Counterparty / Seal ID): width 204pt -> x: 349..553.28
  const leftW = 204;
  const rightW = 204;
  const leftX = MARGIN_X;
  const rightEdge = A4_WIDTH - MARGIN_X;

  const sigDims = signatureImg ? signatureImg.scaleToFit(148, 52) : { width: 120, height: 34 };
  const sigBoxH = Math.max(sigDims.height, 34);

  const entityLines = splitTextToSize(
    `Founder, ${settings.company_name}`,
    cursor.fontBold,
    8.4,
    leftW
  );
  const udyamLines = splitTextToSize(
    settings.gst_udyam_note || "Sole Proprietorship • Bharatpur, Rajasthan",
    cursor.fontRegular,
    7.6,
    leftW
  );
  const addressLines = splitTextToSize(
    settings.company_address || "Bharatpur, Rajasthan",
    cursor.fontRegular,
    7.4,
    leftW
  );
  const preparedLines = preparedBy
    ? splitTextToSize(`Prepared By: ${preparedBy}`, cursor.fontBold, 7.8, leftW)
    : [];

  const leftTextH =
    15 +
    entityLines.length * 11 +
    udyamLines.length * 10 +
    addressLines.length * 10 +
    preparedLines.length * 11;
  const leftTotalH = sigBoxH + 10 + leftTextH;

  const rightNameLines = splitTextToSize(rightPartyName, cursor.fontBold, 10, rightW);
  const rightSubLines = splitTextToSize(rightPartySubtitle, cursor.fontRegular, 8, rightW);
  const rightMetaLines: Array<{ text: string; font: PDFFont; color: RGB }> = [];
  if (sealMeta?.seal_id) {
    splitTextToSize(`Seal ID: ${sealMeta.seal_id}`, cursor.fontMono, 8, rightW).forEach((ln) =>
      rightMetaLines.push({ text: ln, font: cursor.fontMono, color: C_MAROON_DARK })
    );
  }
  if (dispatchedAtIst) {
    splitTextToSize(`Issued: ${dispatchedAtIst}`, cursor.fontRegular, 7.6, rightW).forEach((ln) =>
      rightMetaLines.push({ text: ln, font: cursor.fontRegular, color: C_MUTED })
    );
  }
  if (sealMeta?.valid_until) {
    splitTextToSize(`Valid Until: ${sealMeta.valid_until}`, cursor.fontBold, 7.8, rightW).forEach(
      (ln) => rightMetaLines.push({ text: ln, font: cursor.fontBold, color: C_MAROON })
    );
  }
  if (acknowledgedAt) {
    splitTextToSize(
      `Accepted: ${acknowledgedAt.slice(0, 10)}`,
      cursor.fontBold,
      8,
      rightW
    ).forEach((ln) => rightMetaLines.push({ text: ln, font: cursor.fontBold, color: C_GREEN }));
  }

  const rightTotalH =
    rightNameLines.length * 13 +
    rightSubLines.length * 11 +
    rightMetaLines.length * 11 +
    12;

  const blockH = Math.max(leftTotalH, rightTotalH, 92) + 18;
  cursor.ensureSpace(blockH + 8);

  cursor.page.drawLine({
    start: { x: MARGIN_X, y: cursor.y - 4 },
    end: { x: A4_WIDTH - MARGIN_X, y: cursor.y - 4 },
    thickness: 0.85,
    color: C_PINK_BORDER,
  });

  const topY = cursor.y - 16;

  // Left Zone: Signature image preserving exact aspect ratio + wrapped text
  if (signatureImg) {
    cursor.page.drawImage(signatureImg, {
      x: leftX,
      y: topY - sigDims.height,
      width: sigDims.width,
      height: sigDims.height,
    });
  } else {
    cursor.page.drawText(toPdfSafeText(settings.founder_name), {
      x: leftX,
      y: topY - 22,
      size: 13,
      font: cursor.fontBold,
      color: C_MAROON_DARK,
    });
  }

  let ly = topY - sigBoxH - 12;
  cursor.page.drawText(toPdfSafeText(settings.founder_name), {
    x: leftX,
    y: ly,
    size: 10.2,
    font: cursor.fontBold,
    color: C_MAROON_DARK,
  });
  ly -= 13;

  entityLines.forEach((ln) => {
    cursor.page.drawText(ln, {
      x: leftX,
      y: ly,
      size: 8.4,
      font: cursor.fontBold,
      color: C_INK,
    });
    ly -= 11;
  });
  udyamLines.forEach((ln) => {
    cursor.page.drawText(ln, {
      x: leftX,
      y: ly,
      size: 7.6,
      font: cursor.fontRegular,
      color: C_MUTED,
    });
    ly -= 10;
  });
  addressLines.forEach((ln) => {
    cursor.page.drawText(ln, {
      x: leftX,
      y: ly,
      size: 7.4,
      font: cursor.fontRegular,
      color: C_MUTED,
    });
    ly -= 10;
  });
  preparedLines.forEach((ln) => {
    cursor.page.drawText(ln, {
      x: leftX,
      y: ly,
      size: 7.8,
      font: cursor.fontBold,
      color: C_MAROON,
    });
    ly -= 11;
  });

  // Center Zone: Official Circular Vector Seal (clear gap left & right)
  const cx = MARGIN_X + CONTENT_W / 2;
  const cy = topY - 42;
  cursor.page.drawCircle({
    x: cx,
    y: cy,
    size: 29,
    borderColor: C_MAROON_DARK,
    borderWidth: 1.8,
    color: C_PINK_BG,
  });
  cursor.page.drawCircle({
    x: cx,
    y: cy,
    size: 24,
    borderColor: C_MAROON,
    borderWidth: 0.7,
  });
  const tkW = cursor.fontBold.widthOfTextAtSize("TK", 11);
  cursor.page.drawText("TK", {
    x: cx - tkW / 2,
    y: cy + 5,
    size: 11,
    font: cursor.fontBold,
    color: C_MAROON_DARK,
  });
  const verW = cursor.fontBold.widthOfTextAtSize("VERIFIED", 5.6);
  cursor.page.drawText("VERIFIED", {
    x: cx - verW / 2,
    y: cy - 4.5,
    size: 5.6,
    font: cursor.fontBold,
    color: C_MAROON,
  });
  const cityW = cursor.fontBold.widthOfTextAtSize("BHARATPUR", 4.3);
  cursor.page.drawText("BHARATPUR", {
    x: cx - cityW / 2,
    y: cy - 13,
    size: 4.3,
    font: cursor.fontBold,
    color: C_MAROON_DARK,
  });

  // Right Zone: Counterparty / Seal Attribution wrapped within rightW
  let ry = topY - 6;
  rightNameLines.forEach((ln) => {
    const w = cursor.fontBold.widthOfTextAtSize(ln, 10);
    cursor.page.drawText(ln, {
      x: rightEdge - w,
      y: ry,
      size: 10,
      font: cursor.fontBold,
      color: C_INK,
    });
    ry -= 13;
  });
  rightSubLines.forEach((ln) => {
    const w = cursor.fontRegular.widthOfTextAtSize(ln, 8);
    cursor.page.drawText(ln, {
      x: rightEdge - w,
      y: ry,
      size: 8,
      font: cursor.fontRegular,
      color: C_MUTED,
    });
    ry -= 11;
  });
  rightMetaLines.forEach((item) => {
    const sz = item.font === cursor.fontMono ? 8 : 7.6;
    const w = item.font.widthOfTextAtSize(item.text, sz);
    cursor.page.drawText(item.text, {
      x: rightEdge - w,
      y: ry,
      size: sz,
      font: item.font,
      color: item.color,
    });
    ry -= 11;
  });

  cursor.y = cursor.y - blockH;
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

  cursor.drawMetadataBox(
    [
      ["Agreement Title", agr.title],
      ["Team Member", `${agr.member_name} (${agr.member_role_label})`],
      ["Official Email", agr.member_email],
      ["Effective Date", agr.effective_date],
      ["Entity", settings.company_name],
    ],
    { title: "Team Agreement Summary" }
  );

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
    agr.member_role_label,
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

  cursor.drawMetadataBox(
    [
      ["Agreement Title", agr.title],
      ["Client", `${agr.business_name} (Rep: ${agr.client_name})`],
      [
        "Contract Value",
        agr.contract_value > 0 ? formatPdfINR(agr.contract_value) : "Commission SaaS",
      ],
      ["Validity", `${agr.effective_date} -> ${agr.end_date || "Ongoing"}`],
      ["Contact", [agr.client_phone, agr.client_email].filter(Boolean).join(" | ") || "-"],
    ],
    { title: "Service Agreement Summary" }
  );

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

  cursor.drawMetadataBox(
    [
      ["Bill To", `${inv.client_name} (${inv.business_name})`],
      ["Client Contact", [inv.client_phone, inv.client_email].filter(Boolean).join(" | ") || "-"],
      ["Total Invoice Value", formatPdfINR(inv.total_amount)],
      ["Total Paid to Date", formatPdfINR(paid)],
      ["Remaining Balance Due", formatPdfINR(due)],
      ["UPI ID", settings.default_upi_vpa],
    ],
    { title: `Invoice Summary (${statusLabel})` }
  );

  cursor.drawSectionTitle("Service Line Items");
  for (let i = 0; i < inv.items.length; i++) {
    const it = inv.items[i];
    const lineTitle = `${i + 1}. ${it.service || it.description} (${it.qty} x ${formatPdfINR(it.rate)}) = ${formatPdfINR(it.amount)}`;
    const wrappedTitle = splitTextToSize(lineTitle, cursor.fontBold, 9.5, CONTENT_W - 8);
    wrappedTitle.forEach((ln) => {
      cursor.ensureSpace(16);
      cursor.page.drawText(ln, {
        x: MARGIN_X + 4,
        y: cursor.y,
        size: 9.5,
        font: cursor.fontBold,
        color: C_INK,
      });
      cursor.y -= 13;
    });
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
        (p) =>
          `${p.date} | ${p.method} | UTR: ${p.utr_ref || "-"} | ${formatPdfINR(p.amount)} (${p.status})`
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
    dispatchedAtIst?: string;
    validUntil?: string | null;
    founderSeal: boolean;
    sealId?: string | null;
    sealMeta?: FounderSealMeta | null;
  },
  settings: AppSettings,
  assets?: PdfBrandAssets
): Promise<Uint8Array> {
  const effectiveSealMeta: FounderSealMeta | null =
    params.sealMeta ||
    (params.founderSeal
      ? {
          signed_by: settings.founder_name,
          designation: `Founder & CEO, ${settings.company_name}`,
          seal_id: params.sealId || "TK-SEAL-VERIFIED",
          valid_until: params.validUntil || null,
          signed_at: new Date().toISOString(),
        }
      : null);

  const subtitleParts = [
    `Priority: ${params.priority.toUpperCase()}`,
    params.validUntil ? `Valid Until: ${params.validUntil}` : "",
  ].filter(Boolean);

  const { cursor, signatureImg } = await createBaseCursor(
    settings,
    assets,
    `TK ${params.category.toUpperCase()}`,
    params.referenceNo,
    subtitleParts.join(" | ")
  );

  const metadataRows: Array<[string, string]> = [
    ["Subject", params.subject],
    ["Category", params.category.toUpperCase()],
    ["Priority", params.priority.toUpperCase()],
    ["Audience", params.audience.replace(/_/g, " ").toUpperCase()],
    ["Prepared By", params.senderName],
    ["Recipients", params.recipientSummary],
    ...(params.dispatchedAtIst ? [["Dispatched (IST)", params.dispatchedAtIst] as [string, string]] : []),
    ...(params.validUntil ? [["Valid Until", params.validUntil] as [string, string]] : []),
    ...(effectiveSealMeta?.seal_id
      ? [["Seal ID", effectiveSealMeta.seal_id] as [string, string]]
      : []),
  ];

  cursor.drawMetadataBox(metadataRows, {
    title: `${params.category} Metadata & Attribution`,
  });

  cursor.drawSectionTitle("Official Schedule / Notice Details");
  cursor.drawNoticeContentLines(params.body, 9.8);

  if (params.founderSeal && effectiveSealMeta) {
    const recipientList = params.recipientSummary
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const sealHeading =
      recipientList.length > 1
        ? "Authorized Team & Recipients"
        : recipientList[0] || "Authorized Recipient";
    drawSignatureAndStampBlock(
      cursor,
      settings,
      signatureImg,
      sealHeading,
      `Audience: ${params.audience.replace(/_/g, " ")}`,
      params.senderName,
      null,
      effectiveSealMeta,
      params.dispatchedAtIst
    );
  }

  cursor.drawPageFooter();
  return cursor.doc.save();
}
