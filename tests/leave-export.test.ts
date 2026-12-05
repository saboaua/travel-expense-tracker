import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { buildLeavePdf, buildLeaveXlsx, type LeaveExport } from "../src/lib/leave/export";

let failed = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const person = (name: string, left: number, sick: number | null) => ({ name: name === "Maria" ? "Maria Lopez" : name, first_name: name === "Maria" ? "Maria" : null, last_name: name === "Maria" ? "Lopez" : null, company_number: name === "Maria" ? "E-1001" : null, status: "joined", days_per_year: 20, extra_days: name === "Maria" ? 2 : 0, extra_from: name === "Maria" ? 2026 : null, email: `${name}@x.com`, role: "employee", start_date: "2020-01-01", allowance: 20, carry: 2, bonus: 1, taken: 3.5, closed: 1, adjust: 0, left, sick });
const data = (sick: boolean): LeaveExport => ({
  org: "Harbor", year: 2026, sick_included: sick, people: [person("Maria", 18.5, 2), person("Jon", 18.5, 0)],
  vacation: [{ who: "Maria", from_date: "2026-03-05", from_part: "pm", to_date: "2026-03-06", to_part: "full", days: 1.5, status: "approved" }],
  sick: sick ? [{ who: "Jon", from_date: "2026-04-06", from_part: "full", to_date: "2026-04-06", to_part: "full", days: 1, status: "confirmed" }] : [],
  holidays: [{ date: "2026-01-01", name: "New Year" }], closed: [{ date: "2026-12-24", part: "pm", name: "Early close" }],
});

async function main() {
  for (const sick of [true, false]) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildLeaveXlsx(data(sick), "Vifolio") as unknown as ArrayBuffer);
    eq(wb.worksheets.map((w) => w.name), sick ? ["Days per person", "Vacation", "Sick leave", "Holidays and closed days"] : ["Days per person", "Vacation", "Holidays and closed days"], `sheets (sick ${sick})`);
    const a = wb.getWorksheet("Days per person")!;
    const head = ["Person", "Company number", "First name", "Last name", "Email", "Role", "Status", "Start date", "Days a year", "Extra days a year", "Extra days from"];
    eq(a.getRow(1).values, [undefined, ...head, ...(sick ? ["Days this year", "Carried in", "Bonus", "Taken", "Company closed", "Adjusted", "Left", "Sick days"] : ["Days this year", "Carried in", "Bonus", "Taken", "Company closed", "Adjusted", "Left"])], `people columns (sick ${sick})`);
    eq([a.getRow(2).getCell(2).value, a.getRow(2).getCell(3).value, a.getRow(2).getCell(4).value, a.getRow(2).getCell(5).value, a.getRow(2).getCell(6).value, a.getRow(2).getCell(10).value], ["E-1001", "Maria", "Lopez", "Maria@x.com", "Employee", 2], "every detail of a person");
    eq(a.getRow(2).getCell(18).value, 18.5, "left");
    eq(a.getRow(4).getCell(1).value, "Total", "total row");
    eq(a.getRow(4).getCell(18).value, 37, "total of left");
    eq(wb.getWorksheet("Vacation")!.getRow(2).getCell(2).value, "Thu 5 Mar (afternoon) to Fri 6 Mar", "when, with the half day");
    const pdf = await PDFDocument.load(await buildLeavePdf(data(sick), "Vifolio"));
    eq(pdf.getPageCount() >= 1, true, `pdf has a page (sick ${sick})`);
  }
  if (failed) { console.error(`${failed} failed`); process.exit(1); }
  console.log("leave export ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
