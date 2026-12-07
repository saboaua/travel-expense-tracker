/** The Excel sheet HR uses to enter leave taken before the business used the app: one row per person and year. */
import ExcelJS from "exceljs";

export const HISTORY_COLS = ["Email", "Year", "Yearly vacation days", "Bonus vacation days", "Carried forward", "Vacation days taken", "Sick days taken", "Note"] as const;
/**
 * One person and year. vacation (taken) and sick replace what was entered before. allowance (the year's vacation days),
 * bonus and carry are null when the cell is empty: the person's days for that year are then left as they are.
 */
export type HistoryRow = { email: string; year: number; vacation: number; sick: number; note: string; allowance: number | null; bonus: number | null; carry: number | null };
export type SheetProblem = { row: number; message: string };
export const MAX_HISTORY_ROWS = 500;

const cell = (v: ExcelJS.CellValue): string => {
  if (v == null) return "";
  if (typeof v === "object") { const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[] }; if (o.richText) return o.richText.map((t) => t.text).join(""); if (o.text != null) return String(o.text); if (o.result != null) return String(o.result); return ""; }
  return String(v);
};
const half = (s: string) => { const n = Number(s.replace(",", ".")); return Number.isFinite(n) && n >= 0 && n <= 366 && n * 2 === Math.floor(n * 2) ? n : null; };

/** Reads the sheet. Rows with a problem are listed, not guessed at; nothing is saved here. */
export async function readHistorySheet(buf: ArrayBuffer, thisYear: number): Promise<{ rows: HistoryRow[]; problems: SheetProblem[] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  if (!ws) return { rows: [], problems: [{ row: 0, message: "The file has no sheet." }] };
  const head = Array.from(ws.getRow(1).values as ExcelJS.CellValue[], (v) => cell(v).toLowerCase()); // the first slot of ExcelJS rows is empty
  const at = (test: (h: string) => boolean) => head.findIndex(test);
  // "Vacation days taken" and "Yearly vacation days" both say vacation: taken wins the word "taken", yearly is the other one
  const col = {
    email: at((h) => h.includes("email")), year: at((h) => h.includes("year") && !h.includes("yearly") && !h.includes("vacation")),
    taken: at((h) => h.includes("vacation") && h.includes("taken")), sick: at((h) => h.includes("sick")), note: at((h) => h.includes("note")),
    allowance: at((h) => (h.includes("yearly") || h.includes("vacation")) && !h.includes("taken") && !h.includes("bonus")), bonus: at((h) => h.includes("bonus")), carry: at((h) => h.includes("carr")),
  };
  if (col.year < 1) col.year = at((h) => h === "year");
  if (col.email < 1 || col.year < 1 || (col.taken < 1 && col.sick < 1 && col.allowance < 1 && col.bonus < 1 && col.carry < 1)) return { rows: [], problems: [{ row: 1, message: "Use the downloaded sheet: it needs the columns Email and Year, and at least one of Yearly vacation days, Bonus vacation days, Carried forward, Vacation days taken or Sick days taken." }] };
  const rows: HistoryRow[] = [], problems: SheetProblem[] = [];
  const seen = new Set<string>();
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const email = cell(r.getCell(col.email).value).trim().toLowerCase();
    const yearText = cell(r.getCell(col.year).value).trim();
    const text = (c: number) => (c > 0 ? cell(r.getCell(c).value).trim() : "");
    const vacText = text(col.taken), sickText = text(col.sick), allowText = text(col.allowance), bonusText = text(col.bonus), carryText = text(col.carry);
    if (!email && !yearText && !vacText && !sickText && !allowText && !bonusText && !carryText) return; // an empty row
    if (rows.length + problems.length >= MAX_HISTORY_ROWS) return;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return void problems.push({ row: n, message: "Enter a valid email address." });
    const year = Number(yearText);
    if (!Number.isInteger(year) || year < 2000 || year > thisYear) return void problems.push({ row: n, message: `${email}: the year must be from 2000 to ${thisYear}.` });
    const vacation = vacText === "" ? 0 : half(vacText), sick = sickText === "" ? 0 : half(sickText);
    const opt = (t: string) => (t === "" ? null : half(t));
    const allowance = opt(allowText), bonus = opt(bonusText), carry = opt(carryText);
    if (vacation == null || sick == null || (allowText !== "" && allowance == null) || (bonusText !== "" && bonus == null) || (carryText !== "" && carry == null)) return void problems.push({ row: n, message: `${email}: use whole or half days, from 0 up.` });
    const key = `${email}|${year}`;
    if (seen.has(key)) return void problems.push({ row: n, message: `${email}: ${year} is in the sheet twice.` });
    seen.add(key);
    rows.push({ email, year, vacation, sick, allowance, bonus, carry, note: col.note > 0 ? cell(r.getCell(col.note).value).trim().slice(0, 200) : "" });
  });
  return { rows, problems };
}

/** The sheet to fill in, with one row per person for last year so HR only types the days. */
export async function buildHistoryTemplate(emails: readonly string[], year: number): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Leave taken");
  ws.addRow([...HISTORY_COLS]);
  ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }];
  [34, 8, 20, 20, 18, 20, 18, 36].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  for (const e of emails) ws.addRow([e, year, null, null, null, null, null, null]);
  const help = wb.addWorksheet("How to fill it in");
  ["One row per person and year. Add more rows for more years.", "Year: 2000 up to this year.", "Days: whole or half days. Fill in only what you have.", "Yearly vacation days: the days the person had for that year. Empty: left as it is.", "Bonus vacation days: the bonus days added for that year. Empty: left as it is.", "Carried forward: the days carried in from the year before. Empty: left as it is.", "Vacation days taken and Sick days taken: entering a person and year again replaces what was entered before. It does not add to it.", "Vacation days taken come off the person's balance for that year. Sick days are kept for the record."].forEach((t) => help.addRow([t]));
  help.getColumn(1).width = 100;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
