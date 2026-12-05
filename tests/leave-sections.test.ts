// Who can open which part of Manage, and the Excel sheet for leave taken before the app.
import ExcelJS from "exceljs";
import { SECTION_IDS, canSection, cleanSections, sectionsFor } from "../src/lib/leave/sections";
import { buildHistoryTemplate, readHistorySheet } from "../src/lib/leave/history-sheet";
import { yearsIn } from "../src/components/leave/StaffTab";

let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

eq("the owner has every part", SECTION_IDS.every((id) => canSection("owner", [], id)), true);
eq("HR has what is switched on", [canSection("hr", ["staff"], "staff"), canSection("hr", ["staff"], "people")], [true, false]);
eq("HR has everything when nothing is stored yet", canSection("hr", undefined, "settings"), true);
eq("an approver and an employee have none", [canSection("approver", SECTION_IDS, "people"), canSection("employee", SECTION_IDS, "staff"), canSection(undefined, SECTION_IDS, "staff")], [false, false, false]);
eq("unknown names are dropped", cleanSections(["people", "everything", 4]), ["people"]);
eq("HR with nothing sees no Manage", sectionsFor("hr", []).length, 0);
eq("HR with two sees those two, in order", sectionsFor("hr", ["history", "people"]).map((s) => s.id), ["people", "history"]);
eq("years in the company", [yearsIn("2020-03-01", 2026), yearsIn("2026-01-01", 2026), yearsIn("2027-01-01", 2026)], [6, 0, 0]);

async function sheet(rows: (string | number | null)[][]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("x");
  ws.addRow(["Email", "Year", "Vacation days taken", "Sick days taken", "Note"]); rows.forEach((r) => ws.addRow(r));
  const b = await wb.xlsx.writeBuffer(); return b as ArrayBuffer;
}
async function main() {
  const r = await readHistorySheet(await sheet([
    ["Maria@Example.com", 2025, 12, 2, "paper list"], ["jon@example.com", 2025, "7,5", null, null], ["bad", 2025, 1, 0, null], ["tom@example.com", 1999, 1, 0, null],
    ["tom@example.com", 2025, 1.3, 0, null], ["maria@example.com", 2025, 3, 0, null], [null, null, null, null, null], ["ana@example.com", 2025, null, null, null],
  ]), 2026);
  eq("good rows are read, emails lower-cased, commas accepted", r.rows.map((x) => [x.email, x.year, x.vacation, x.sick, x.note]), [["maria@example.com", 2025, 12, 2, "paper list"], ["jon@example.com", 2025, 7.5, 0, ""], ["ana@example.com", 2025, 0, 0, ""]]);
  eq("bad rows are listed with their row number", r.problems.map((p) => p.row), [4, 5, 6, 7]);
  eq("an empty row is skipped without a complaint", r.problems.some((p) => p.row === 8), false);
  const wrong = await readHistorySheet(await (async () => { const wb = new ExcelJS.Workbook(); wb.addWorksheet("x").addRow(["Name", "Days"]); return (await wb.xlsx.writeBuffer()) as ArrayBuffer; })(), 2026);
  eq("a sheet without the columns is refused", [wrong.rows.length, wrong.problems.length], [0, 1]);
  const tpl = await buildHistoryTemplate(["a@example.com", "b@example.com"], 2025);
  const back = await readHistorySheet(tpl.buffer.slice(tpl.byteOffset, tpl.byteOffset + tpl.byteLength) as ArrayBuffer, 2026);
  eq("the template lists people for last year and reads back as zero days", back.rows.map((x) => [x.email, x.year, x.vacation]), [["a@example.com", 2025, 0], ["b@example.com", 2025, 0]]);
  if (fail) { console.error(`${fail} failed`); process.exit(1); }
  console.log("leave sections ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
