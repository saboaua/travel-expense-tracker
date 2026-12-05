/** The Excel sheet HR uses to enter leave taken before the business used the app: one row per person and year. */
import ExcelJS from "exceljs";

export const HISTORY_COLS = ["Email", "Year", "Vacation days taken", "Sick days taken", "Note"] as const;
export type HistoryRow = { email: string; year: number; vacation: number; sick: number; note: string };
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
  const at = (word: string) => head.findIndex((h) => h.includes(word));
  const col = { email: at("email"), year: at("year"), vac: at("vacation"), sick: at("sick"), note: at("note") };
  if (col.email < 1 || col.year < 1 || (col.vac < 1 && col.sick < 1)) return { rows: [], problems: [{ row: 1, message: "Use the downloaded sheet: it needs the columns Email, Year, Vacation days taken and Sick days taken." }] };
  const rows: HistoryRow[] = [], problems: SheetProblem[] = [];
  const seen = new Set<string>();
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const email = cell(r.getCell(col.email).value).trim().toLowerCase();
    const yearText = cell(r.getCell(col.year).value).trim();
    const vacText = col.vac > 0 ? cell(r.getCell(col.vac).value).trim() : "", sickText = col.sick > 0 ? cell(r.getCell(col.sick).value).trim() : "";
    if (!email && !yearText && !vacText && !sickText) return; // an empty row
    if (rows.length + problems.length >= MAX_HISTORY_ROWS) return;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return void problems.push({ row: n, message: "Enter a valid email address." });
    const year = Number(yearText);
    if (!Number.isInteger(year) || year < 2000 || year > thisYear) return void problems.push({ row: n, message: `${email}: the year must be from 2000 to ${thisYear}.` });
    const vacation = vacText === "" ? 0 : half(vacText), sick = sickText === "" ? 0 : half(sickText);
    if (vacation == null || sick == null) return void problems.push({ row: n, message: `${email}: use whole or half days, from 0 up.` });
    const key = `${email}|${year}`;
    if (seen.has(key)) return void problems.push({ row: n, message: `${email}: ${year} is in the sheet twice.` });
    seen.add(key);
    rows.push({ email, year, vacation, sick, note: col.note > 0 ? cell(r.getCell(col.note).value).trim().slice(0, 200) : "" });
  });
  return { rows, problems };
}

/** The sheet to fill in, with one row per person for last year so HR only types the days. */
export async function buildHistoryTemplate(emails: readonly string[], year: number): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Leave taken");
  ws.addRow([...HISTORY_COLS]);
  ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }];
  [34, 8, 22, 18, 36].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  for (const e of emails) ws.addRow([e, year, null, null, null]);
  const help = wb.addWorksheet("How to fill it in");
  ["One row per person and year. Add more rows for more years.", "Year: 2000 up to this year.", "Days: whole or half days. Leave empty for none.", "Entering a person and year again replaces what was entered before. It does not add to it.", "Vacation days come off the person's balance for that year. Sick days are kept for the record."].forEach((t) => help.addRow([t]));
  help.getColumn(1).width = 100;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
