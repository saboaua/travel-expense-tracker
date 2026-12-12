/** What the invoice, receipt, statement and month report PDFs share: the colours, Latin-1 safe text, and the business mark (its logo, or a round placeholder with its initials). */
import { rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { initialsOf } from "@/lib/leave/card";

export type PdfBusiness = { name: string; logo?: { bytes: Uint8Array; type: "png" | "jpg" } | null; phone?: string | null; email?: string | null; address?: string | null; pay?: string | null };
export type PdfClient = { name: string; phone?: string | null; email?: string | null; address?: string | null };

// The standard PDF fonts cover Latin-1 only; anything else prints as "?"
export const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
export const BLUE = rgb(0.114, 0.365, 0.949), INK = rgb(0.06, 0.09, 0.16), MUTED = rgb(0.39, 0.45, 0.55), LINE = rgb(0.89, 0.91, 0.94), SOFT = rgb(0.91, 0.94, 1);
/** The size of the business mark on the page header. */
export const MARK = 52;

/** Draws the business mark with its top-left corner at (x, top). A logo that cannot be read falls back to the placeholder. */
export async function drawBusinessMark(pdf: PDFDocument, page: PDFPage, bold: PDFFont, b: PdfBusiness, x: number, top: number): Promise<void> {
  let img: PDFImage | null = null;
  if (b.logo) { try { img = b.logo.type === "png" ? await pdf.embedPng(b.logo.bytes) : await pdf.embedJpg(b.logo.bytes); } catch { img = null; } }
  if (img) {
    const s = Math.min(MARK / img.width, MARK / img.height);
    page.drawImage(img, { x, y: top - img.height * s, width: img.width * s, height: img.height * s });
    return;
  }
  page.drawCircle({ x: x + MARK / 2, y: top - MARK / 2, size: MARK / 2, color: SOFT, borderColor: BLUE, borderWidth: 1 });
  const t = initialsOf(b.name);
  page.drawText(t, { x: x + MARK / 2 - bold.widthOfTextAtSize(t, 17) / 2, y: top - MARK / 2 - 6, size: 17, font: bold, color: BLUE });
}
