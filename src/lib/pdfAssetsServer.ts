import fs from "fs";
import path from "path";
import sharp from "sharp";
import { PdfBrandAssets } from "./pdfGenerator";

let cachedAssets: PdfBrandAssets | null = null;

export async function loadServerPdfAssets(): Promise<PdfBrandAssets> {
  if (cachedAssets) return cachedAssets;

  let signaturePng: Buffer | null = null;
  let logoPng: Buffer | null = null;

  try {
    const sigPath = path.join(process.cwd(), "public", "images", "signature.webp");
    if (fs.existsSync(sigPath)) {
      signaturePng = await sharp(fs.readFileSync(sigPath)).png().toBuffer();
    }
  } catch {
    signaturePng = null;
  }

  try {
    const iconPath = path.join(process.cwd(), "public", "icon-192.png");
    if (fs.existsSync(iconPath)) {
      logoPng = fs.readFileSync(iconPath);
    } else {
      const logoWebp = path.join(process.cwd(), "public", "images", "logo.webp");
      if (fs.existsSync(logoWebp)) {
        logoPng = await sharp(fs.readFileSync(logoWebp)).png().toBuffer();
      }
    }
  } catch {
    logoPng = null;
  }

  cachedAssets = { signaturePng, logoPng };
  return cachedAssets;
}
