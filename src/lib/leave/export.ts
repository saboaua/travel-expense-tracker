import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { rangeText } from "@/lib/leave/format";
import type { DayPart } from "@/lib/leave/days";

/** What the database's leave_export returns. */
export type ExportPerson = { name: string; first_name?: string | null; last_name?: string | null; company_number?: string | null; email: string; role: string; status?: string; start_date: string; days_per_year?: number | null; extra_days?: number | null; extra_from?: number | null; allowance: number; carry: number; bonus: number; taken: number; closed: number; adjust: number; left: number; sick: number | null };
export type ExportSpan = { who: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; mid_part?: DayPart; days: number; status: string };
export type LeaveExport = {
  org: string; year: number; sick_included: boolean; people: ExportPerson[]; vacation: ExportSpan[]; sick: ExportSpan[];
  holidays: { date: string; name: string }[]; closed: { date: string; part: DayPart; name: string; deducts?: boolean }[];
};

const PEOPLE_COLS = ["Person", "Days this year", "Carried in", "Bonus", "Taken", "Company closed", "Adjusted", "Left", "Sick days"] as const;
const personRow = (p: ExportPerson, sick: boolean) => [p.company_number ? `${p.name} (${p.company_number})` : p.name, p.allowance, p.carry, p.bonus, p.taken, p.closed, p.adjust, p.left, sick ? (p.sick ?? 0) : null];
const ROLE_TEXT: Record<string, string> = { owner: "Owner", hr: "HR", approver: "Approver", employee: "Employee", view: "View only" };
const DETAIL_COLS = ["Person", "Company number", "First name", "Last name", "Email", "Role", "Status", "Start date", "Days a year", "Extra days a year", "Extra days from"] as const;
const detailRow = (p: ExportPerson) => [p.name, p.company_number ?? "", p.first_name ?? "", p.last_name ?? "", p.email, ROLE_TEXT[p.role] ?? p.role, p.status === "joined" ? "Joined" : p.status === "invited" ? "Invited" : p.status ?? "", p.start_date, p.days_per_year ?? "", p.extra_days ?? 0, p.extra_days ? (p.extra_from ?? "") : ""];
const spanText = (s: ExportSpan) => rangeText(s.from_date, s.from_part, s.to_date, s.to_part, s.mid_part);
const STATUS: Record<string, string> = { approved: "Approved", pending: "Waiting", declined: "Declined", confirmed: "Confirmed", reported: "Not confirmed yet" };
const totals = (people: ExportPerson[]) => ["Total", ...(["allowance", "carry", "bonus", "taken", "closed", "adjust", "left"] as const).map((k) => people.reduce((n, p) => n + p[k], 0))];

/** An Excel file: one sheet for the days of each person, one for vacation, one for sick leave (only when the viewer may see it), one for holidays and closed days. */
export async function buildLeaveXlsx(d: LeaveExport, app: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = app; wb.created = new Date();
  const style = (ws: ExcelJS.Worksheet, widths: number[]) => {
    ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }];
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  };
  // Every detail of each person first, then their days
  const a = wb.addWorksheet("Days per person");
  a.addRow([...DETAIL_COLS, ...PEOPLE_COLS.slice(1)].filter((_, i) => d.sick_included || i < DETAIL_COLS.length + 7));
  for (const p of d.people) a.addRow([...detailRow(p), ...personRow(p, d.sick_included).slice(1)].filter((_, i) => d.sick_included || i < DETAIL_COLS.length + 7));
  const t = totals(d.people).slice(1); a.addRow([...DETAIL_COLS.map((_, i) => (i === 0 ? "Total" : "")), ...(d.sick_included ? [...t, d.people.reduce((n, p) => n + (p.sick ?? 0), 0)] : t)]).font = { bold: true };
  style(a, [24, 16, 14, 14, 28, 12, 10, 12, 12, 14, 14, 12, 10, 10, 16, 10, 10, 11]);
  const v = wb.addWorksheet("Vacation");
  v.addRow(["Person", "When", "Days", "Status"]);
  for (const s of d.vacation) v.addRow([s.who, spanText(s), s.days, STATUS[s.status] ?? s.status]);
  style(v, [24, 40, 8, 18]);
  if (d.sick_included) {
    const k = wb.addWorksheet("Sick leave");
    k.addRow(["Person", "When", "Days", "Status"]);
    for (const s of d.sick) k.addRow([s.who, spanText(s), s.days, STATUS[s.status] ?? s.status]);
    style(k, [24, 40, 8, 18]);
  }
  const h = wb.addWorksheet("Holidays and closed days");
  h.addRow(["Date", "Name", "Kind"]);
  for (const x of d.holidays) h.addRow([x.date, x.name, "Holiday"]);
  for (const x of d.closed) h.addRow([x.date, x.name, `${x.part === "full" ? "Company closed" : `Company closed (${x.part === "am" ? "morning" : "afternoon"})`}${x.deducts === false ? ", company absorbs it (no days taken)" : ""}`]);
  style(h, [14, 36, 28]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A PDF: the same days table, then vacation, then sick leave when allowed. Plain and printable. */
export async function buildLeavePdf(d: LeaveExport, app: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595, H = 842, M = 40;
  let page = pdf.addPage([W, H]); let y = H - M;
  const ensure = (n: number) => { if (y - n < M) { page = pdf.addPage([W, H]); y = H - M; } };
  const text = (s: string, x: number, size = 10, f = font) => page.drawText(s.replace(/[^\x20-\x7E]/g, "?"), { x, y, size, font: f, color: rgb(0.1, 0.1, 0.1) });
  const fit = (s: string, max: number, size: number, f = font) => { let o = s; while (o.length > 1 && f.widthOfTextAtSize(o, size) > max) o = o.slice(0, -1); return o === s ? s : `${o.slice(0, -1)}.`; };
  text(`${d.org}: vacation and sick leave ${d.year}`, M, 16, bold); y -= 18;
  text(`Created with ${app}`, M, 9); y -= 24;
  const table = (title: string, head: string[], widths: number[], rows: (string | number | null)[][], boldLast = false) => {
    ensure(40); text(title, M, 12, bold); y -= 18;
    const line = (cells: (string | number | null)[], f = font) => {
      ensure(16); let x = M;
      cells.forEach((c, i) => { text(fit(String(c ?? ""), widths[i] - 6, 9, f), x, 9, f); x += widths[i]; });
      y -= 14;
    };
    line(head, bold);
    rows.forEach((r, i) => line(r, boldLast && i === rows.length - 1 ? bold : font));
    if (rows.length === 0) { text("Nothing.", M, 9); y -= 14; }
    y -= 12;
  };
  const fmt = (n: number | null) => (n == null ? "" : Number.isInteger(n) ? String(n) : n.toFixed(1));
  const cols = d.sick_included ? PEOPLE_COLS : PEOPLE_COLS.slice(0, 8);
  const rows = d.people.map((p) => personRow(p, d.sick_included).slice(0, cols.length).map((c, i) => (i === 0 ? c : fmt(c as number | null))));
  const tot = totals(d.people).map((c, i) => (i === 0 ? c : fmt(c as number)));
  table("Days per person", [...cols], [110, 55, 50, 45, 45, 60, 50, 45, 55].slice(0, cols.length), [...rows, d.sick_included ? [...tot, fmt(d.people.reduce((n, p) => n + (p.sick ?? 0), 0))] : tot], true);
  table("Vacation", ["Person", "When", "Days", "Status"], [110, 270, 50, 85], d.vacation.map((s) => [s.who, spanText(s), fmt(s.days), STATUS[s.status] ?? s.status]));
  if (d.sick_included) table("Sick leave", ["Person", "When", "Days", "Status"], [110, 270, 50, 85], d.sick.map((s) => [s.who, spanText(s), fmt(s.days), STATUS[s.status] ?? s.status]));
  return pdf.save();
}
