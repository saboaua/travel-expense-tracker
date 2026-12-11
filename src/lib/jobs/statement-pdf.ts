import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { moneyText } from "@/lib/jobs/invoice";
import type { PdfBusiness, PdfClient } from "@/lib/jobs/invoice-pdf";
import { monthName, type MonthSummary, type Statement } from "@/lib/jobs/revenue";

const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
const BLUE = rgb(0.114, 0.365, 0.949), INK = rgb(0.06, 0.09, 0.16), MUTED = rgb(0.39, 0.45, 0.55), LINE = rgb(0.89, 0.91, 0.94), SOFT = rgb(0.91, 0.94, 1);
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

async function frame(business: PdfBusiness, title: string, sub: string) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 48, R = W - M;
  let page = pdf.addPage([W, H]);
  let y = H - M;
  const txt = (s: string, x: number, size = 10, f = font, color = INK) => page.drawText(safe(s), { x, y, size, font: f, color });
  const right = (s: string, xr: number, size = 10, f = font, color = INK) => page.drawText(safe(s), { x: xr - f.widthOfTextAtSize(safe(s), size), y, size, font: f, color });
  const need = (h: number) => { if (y - h < M) { page = pdf.addPage([W, H]); y = H - M; } };
  let img = null;
  if (business.logo) { try { img = business.logo.type === "png" ? await pdf.embedPng(business.logo.bytes) : await pdf.embedJpg(business.logo.bytes); } catch { img = null; } }
  const L = 52;
  if (img) { const s = Math.min(L / img.width, L / img.height); page.drawImage(img, { x: M, y: y - img.height * s, width: img.width * s, height: img.height * s }); }
  else { page.drawCircle({ x: M + L / 2, y: y - L / 2, size: L / 2, color: SOFT, borderColor: BLUE, borderWidth: 1 }); const t = initials(business.name); page.drawText(t, { x: M + L / 2 - bold.widthOfTextAtSize(t, 17) / 2, y: y - L / 2 - 6, size: 17, font: bold, color: BLUE }); }
  const tx = M + L + 14;
  y -= 14; txt(business.name, tx, 15, bold);
  for (const l of [business.address, business.phone, business.email].filter(Boolean) as string[]) { y -= 13; txt(l, tx, 9, font, MUTED); }
  const top = H - M;
  y = top - 14; right(title, R, 20, bold, BLUE);
  y -= 18; right(sub, R, 10, bold);
  y = Math.min(y, top - L) - 26;
  return { pdf, font, bold, W, H, M, R, get page() { return page; }, get y() { return y; }, set y(v: number) { y = v; }, txt, right, need };
}

/** A client's statement for a month: balance brought forward, the month's invoices and payments with a running balance, and what is owed at the end. */
export async function buildStatementPdf(o: { business: PdfBusiness; client: PdfClient; statement: Statement }): Promise<Uint8Array> {
  const { statement: s } = o;
  const f = await frame(o.business, "STATEMENT", monthName(s.ym));
  const { M, R, font, bold, txt, right } = f;
  f.txt("PREPARED FOR", M, 8, bold, MUTED); f.y -= 14;
  f.txt(o.client.name, M, 11, bold);
  for (const l of [o.client.address, o.client.phone, o.client.email].filter(Boolean) as string[]) { f.y -= 13; f.txt(l, M, 9, font, MUTED); }
  f.y -= 28;
  const cCharge = R - 170, cPay = R - 95, cBal = R;
  f.page.drawRectangle({ x: M, y: f.y - 6, width: R - M, height: 22, color: SOFT });
  txt("Date", M + 8, 9, bold, BLUE); txt("Details", M + 80, 9, bold, BLUE); right("Charges", cCharge, 9, bold, BLUE); right("Payments", cPay, 9, bold, BLUE); right("Balance", cBal - 8, 9, bold, BLUE);
  f.y -= 22;
  const line = (d: string, t: string, c: string, p: string, b: string, strong = false) => { f.need(20); txt(d, M + 8, 10); txt(t, M + 80, 10, strong ? bold : font); if (c) right(c, cCharge); if (p) right(p, cPay); right(b, cBal - 8, 10, strong ? bold : font); f.y -= 15; f.page.drawLine({ start: { x: M, y: f.y + 9 }, end: { x: R, y: f.y + 9 }, thickness: 0.5, color: LINE }); f.y -= 4; };
  line("", "Balance brought forward", "", "", s.previous.toFixed(2), true);
  for (const e of s.entries) line(e.date, e.text, e.charge ? e.charge.toFixed(2) : "", e.payment ? e.payment.toFixed(2) : "", e.balance.toFixed(2));
  if (s.entries.length === 0) { f.y += 4; f.txt("No invoices or payments this month.", M + 80, 10, font, MUTED); f.y -= 19; }
  f.need(70); f.y -= 10;
  f.page.drawLine({ start: { x: R - 220, y: f.y + 12 }, end: { x: R, y: f.y + 12 }, thickness: 0.8, color: INK });
  f.txt("Charges this month", R - 220, 10, font, MUTED); right(moneyText(s.charged, s.currency), R - 8); f.y -= 14;
  f.txt("Payments this month", R - 220, 10, font, MUTED); right(moneyText(s.paid, s.currency), R - 8); f.y -= 20;
  f.txt(s.closing > 0 ? "Amount due" : "Balance", R - 220, 12, bold); right(moneyText(s.closing, s.currency), R - 8, 12, bold, s.closing > 0 ? BLUE : INK); f.y -= 26;
  if (s.closing > 0 && o.business.pay) {
    f.txt("HOW TO PAY", M, 8, bold, MUTED); f.y -= 14;
    for (const r of safe(o.business.pay).split(/\r?\n/)) { f.need(14); f.txt(r, M, 9.5); f.y -= 12; }
    f.y -= 4; f.txt("After you pay, please send your proof of payment" + (o.business.phone ? ` to ${o.business.phone}.` : "."), M, 9.5, font, MUTED);
  }
  return f.pdf.save();
}

/** The month at a glance for the owner: invoiced, collected and owed, and the same by client. */
export async function buildMonthReportPdf(o: { business: PdfBusiness; ym: string; summaries: readonly MonthSummary[]; names: Record<string, string> }): Promise<Uint8Array> {
  const f = await frame(o.business, "REVENUE", monthName(o.ym));
  const { M, R, bold, txt, right } = f;
  for (const s of o.summaries) {
    f.need(120);
    f.txt(`${s.currency}`, M, 11, bold, BLUE); f.y -= 18;
    const cols = [["Invoiced", s.invoiced], ["Collected", s.collected], ["Still owed", s.owed]] as const;
    const w = (R - M) / 3;
    cols.forEach(([label, v], i) => { const x = M + i * w; f.page.drawText(label, { x, y: f.y, size: 9, font: f.font, color: MUTED }); f.page.drawText(safe(moneyText(v, s.currency)), { x, y: f.y - 16, size: 14, font: bold, color: INK }); });
    f.y -= 40;
    f.txt(`${s.invoices} ${s.invoices === 1 ? "invoice" : "invoices"} issued, ${s.paidCount} ${s.paidCount === 1 ? "payment" : "payments"} received`, M, 9, f.font, MUTED); f.y -= 22;
    f.page.drawRectangle({ x: M, y: f.y - 6, width: R - M, height: 22, color: SOFT });
    txt("Client", M + 8, 9, bold, BLUE); right("Invoiced", R - 190, 9, bold, BLUE); right("Collected", R - 100, 9, bold, BLUE); right("Owed", R - 8, 9, bold, BLUE); f.y -= 22;
    for (const r of s.byClient) { f.need(20); txt(o.names[r.client_id] ?? "Client", M + 8, 10); right(r.invoiced.toFixed(2), R - 190); right(r.collected.toFixed(2), R - 100); right(r.owed.toFixed(2), R - 8); f.y -= 15; f.page.drawLine({ start: { x: M, y: f.y + 9 }, end: { x: R, y: f.y + 9 }, thickness: 0.5, color: LINE }); f.y -= 4; }
    f.y -= 18;
  }
  return f.pdf.save();
}
