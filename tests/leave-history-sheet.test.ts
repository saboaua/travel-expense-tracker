import ExcelJS from "exceljs";
import { buildHistoryTemplate, readHistorySheet, HISTORY_COLS } from "../src/lib/leave/history-sheet";
let fails = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.error("FAIL", m, JSON.stringify(a), JSON.stringify(b)); } };
async function sheet(head: string[], rows: (string | number | null)[][]) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("x"); ws.addRow(head); rows.forEach((r) => ws.addRow(r));
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
(async () => {
  // the new sheet: yearly days, bonus, carried forward, taken, sick
  const full = await readHistorySheet(await sheet([...HISTORY_COLS], [["Ana@x.com", 2025, 20, 2, 5, 12, 3, "closed year"], ["b@x.com", 2025, null, null, null, 4, null, ""]]), 2026);
  eq(full.problems, [], "no problems");
  eq(full.rows[0], { email: "ana@x.com", year: 2025, vacation: 12, sick: 3, allowance: 20, bonus: 2, carry: 5, note: "closed year" }, "all five columns read");
  eq([full.rows[1].allowance, full.rows[1].bonus, full.rows[1].carry, full.rows[1].vacation], [null, null, null, 4], "empty cells stay empty (left as they are)");
  // the old sheet still works
  const old = await readHistorySheet(await sheet(["Email", "Year", "Vacation days taken", "Sick days taken", "Note"], [["c@x.com", 2024, 7, 1, ""]]), 2026);
  eq(old.rows[0], { email: "c@x.com", year: 2024, vacation: 7, sick: 1, allowance: null, bonus: null, carry: null, note: "" }, "the old sheet still reads");
  // a bad value is listed, not guessed at
  const bad = await readHistorySheet(await sheet([...HISTORY_COLS], [["d@x.com", 2025, "abc", null, null, null, null, ""], ["e@x.com", 2025, 1, 0.3, null, null, null, ""]]), 2026);
  eq(bad.rows.length, 0, "bad rows are not imported");
  eq(bad.problems.length, 1 + 1, "both bad rows are listed");
  // the template has every column
  const tpl = new ExcelJS.Workbook(); await tpl.xlsx.load((await buildHistoryTemplate(["z@x.com"], 2025)) as never);
  eq(Array.from(tpl.worksheets[0].getRow(1).values as ExcelJS.CellValue[]).slice(1), [...HISTORY_COLS], "template header");
  if (fails) process.exit(1);
  console.log("leave-history-sheet ok");
})();
