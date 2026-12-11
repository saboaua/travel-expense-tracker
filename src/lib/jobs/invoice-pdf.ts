import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage } from "pdf-lib";
import { invoiceNo, invoiceTotals, lineAmount, METHOD_WORD, moneyText, type Invoice, type InvoiceLine } from "@/lib/jobs/invoice";

export type PdfBusiness = { name: string; logo?: { bytes: Uint8Array; type: "png" | "jpg" } | null; phone?: string | null; email?: string | null; address?: string | null; pay?: string | null };
export type PdfClient = { name: string; phone?: string | null; email?: string | null; address?: string | null };

// The standard PDF fonts cover Latin-1 only; anything else prints as "?"
const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
const BLUE = rgb(0.114, 0.365, 0.949), INK = rgb(0.06, 0.09, 0.16), MUTED = rgb(0.39, 0.45, 0.55), LINE = rgb(0.89, 0.91, 0.94), SOFT = rgb(0.91, 0.94, 1);

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of safe(text).split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next; else { if (line) out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

/** An invoice as an A4 PDF, or its receipt (the same page with a PAID mark and the payment details) when `receipt` is true. The logo is the business's, or a round placeholder with its initials. */
export async function buildInvoicePdf(o: { business: PdfBusiness; client: PdfClient; invoice: Invoice; lines: readonly InvoiceLine[]; receipt?: boolean }): Promise<Uint8Array> {
  const { business: b, client: c, invoice: inv, lines } = o;
  const receipt = !!o.receipt && inv.status === "paid";
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 48, R = W - M;
  let page = pdf.addPage([W, H]);
  let y = H - M;
  const txt = (s: string, x: number, size = 10, f = font, color = INK) => page.drawText(safe(s), { x, y, size, font: f, color });
  const right = (s: string, xr: number, size = 10, f = font, color = INK) => page.drawText(safe(s), { x: xr - f.widthOfTextAtSize(safe(s), size), y, size, font: f, color });
  const need = (h: number) => { if (y - h < M) { page = pdf.addPage([W, H]); y = H - M; } };

  // header: logo or placeholder, business name and contact on the left; title and number on the right
  let img: PDFImage | null = null;
  if (b.logo) { try { img = b.logo.type === "png" ? await pdf.embedPng(b.logo.bytes) : await pdf.embedJpg(b.logo.bytes); } catch { img = null; } }
  const L = 52;
  if (img) { const s = Math.min(L / img.width, L / img.height); page.drawImage(img, { x: M, y: y - img.height * s, width: img.width * s, height: img.height * s }); }
  else {
    page.drawCircle({ x: M + L / 2, y: y - L / 2, size: L / 2, color: SOFT, borderColor: BLUE, borderWidth: 1 });
    const t = initials(b.name);
    page.drawText(t, { x: M + L / 2 - bold.widthOfTextAtSize(t, 17) / 2, y: y - L / 2 - 6, size: 17, font: bold, color: BLUE });
  }
  const tx = M + L + 14;
  y -= 14; txt(b.name, tx, 15, bold);
  for (const l of [b.address, b.phone, b.email].filter(Boolean) as string[]) { y -= 13; txt(l, tx, 9, font, MUTED); }
  const top = H - M;
  y = top - 14; right(receipt ? "RECEIPT" : "INVOICE", R, 20, bold, BLUE);
  y -= 18; right(`No. ${invoiceNo(inv.number)}`, R, 10, bold);
  y -= 13; right(`Date: ${inv.issue_date}`, R, 9, font, MUTED);
  if (inv.due_date && !receipt) { y -= 12; right(`Due: ${inv.due_date}`, R, 9, font, MUTED); }
  y = Math.min(y, top - L) - 26;

  // bill to
  txt("BILL TO", M, 8, bold, MUTED); y -= 14;
  txt(c.name, M, 11, bold);
  for (const l of [c.address, c.phone, c.email].filter(Boolean) as string[]) { y -= 13; txt(l, M, 9, font, MUTED); }
  y -= 28;

  // table
  const cQty = R - 190, cPrice = R - 95, cAmt = R;
  page.drawRectangle({ x: M, y: y - 6, width: R - M, height: 22, color: SOFT });
  txt("Description", M + 8, 9, bold, BLUE); right("Qty", cQty, 9, bold, BLUE); right("Unit price", cPrice, 9, bold, BLUE); right("Amount", cAmt - 8, 9, bold, BLUE);
  y -= 22;
  for (const l of lines) {
    const rows = wrap(l.description, font, 10, cQty - M - 60);
    need(rows.length * 13 + 12);
    for (const [i, r] of rows.entries()) { txt(r, M + 8, 10); if (i === 0) { right(String(l.qty), cQty); right(l.unit_price.toFixed(2), cPrice); right(lineAmount(l).toFixed(2), cAmt - 8); } y -= 13; }
    y -= 3; page.drawLine({ start: { x: M, y: y + 4 }, end: { x: R, y: y + 4 }, thickness: 0.5, color: LINE }); y -= 6;
  }

  // totals
  const t = invoiceTotals(lines, inv.tax_pct, inv.discount);
  need(90);
  y -= 8;
  const row = (label: string, value: string, strong = false) => { txt(label, cPrice - 70, strong ? 11 : 10, strong ? bold : font, strong ? INK : MUTED); right(value, cAmt - 8, strong ? 11 : 10, strong ? bold : font); y -= strong ? 18 : 14; };
  row("Subtotal", moneyText(t.subtotal, inv.currency));
  if (t.discount > 0) row("Discount", `-${moneyText(t.discount, inv.currency)}`);
  if (inv.tax_pct > 0) row(`Tax ${inv.tax_pct}%`, moneyText(t.tax, inv.currency));
  page.drawLine({ start: { x: cPrice - 70, y: y + 10 }, end: { x: R, y: y + 10 }, thickness: 0.8, color: INK });
  y -= 2; row("Total", moneyText(inv.total, inv.currency), true);

  // paid, or how to pay
  y -= 12;
  if (receipt) {
    need(70);
    page.drawRectangle({ x: M, y: y - 44, width: R - M, height: 52, color: rgb(0.91, 0.98, 0.93), borderColor: rgb(0.13, 0.6, 0.3), borderWidth: 0.8 });
    y -= 8; txt("PAID", M + 12, 14, bold, rgb(0.08, 0.45, 0.2));
    y -= 18; txt(`Paid on ${inv.paid_on ?? ""}${inv.paid_method ? ` by ${METHOD_WORD[inv.paid_method].toLowerCase()}` : ""}${inv.paid_note ? ` (${inv.paid_note})` : ""}. Thank you.`, M + 12, 9.5);
    y -= 34;
  } else if (b.pay) {
    const rows = wrap(b.pay, font, 9.5, R - M - 24);
    need(rows.length * 12 + 50);
    txt("HOW TO PAY", M, 8, bold, MUTED); y -= 14;
    for (const r of rows) { txt(r, M, 9.5); y -= 12; }
    y -= 4; txt("After you pay, please send your proof of payment" + (b.phone ? ` to ${b.phone}.` : "."), M, 9.5, font, MUTED); y -= 18;
  }
  if (inv.notes) {
    const rows = wrap(inv.notes, font, 9.5, R - M);
    need(rows.length * 12 + 24);
    txt("NOTES", M, 8, bold, MUTED); y -= 14;
    for (const r of rows) { txt(r, M, 9.5); y -= 12; }
  }
  return pdf.save();
}
