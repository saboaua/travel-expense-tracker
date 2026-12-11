import { PDFDocument } from "pdf-lib";
import { invoiceNo, type Invoice } from "../src/lib/jobs/invoice";
import { currenciesIn, monthEnd, monthName, monthSummary, shiftMonth, statementFor } from "../src/lib/jobs/revenue";
import { buildMonthReportPdf, buildStatementPdf } from "../src/lib/jobs/statement-pdf";
let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

eq("month end", [monthEnd("2026-12"), monthEnd("2027-02"), monthEnd("2028-02")], ["2026-12-31", "2027-02-28", "2028-02-29"]);
eq("month moves across the year", [shiftMonth("2026-12", 1), shiftMonth("2026-01", -1), shiftMonth("2026-06", 0)], ["2027-01", "2025-12", "2026-06"]);
eq("month name", monthName("2026-12"), "December 2026");

const inv = (n: number, client: string, issue: string, total: number, status: Invoice["status"], paid_on: string | null = null, currency = "AWG"): Invoice =>
  ({ id: `i${n}`, org_id: "o", number: n, client_id: client, job_id: null, issue_date: issue, due_date: null, currency, tax_pct: 0, discount: 0, notes: null, status, total, paid_on, paid_method: paid_on ? "cash" : null, paid_note: null });
const all = [
  inv(1, "maria", "2026-11-20", 500, "paid", "2026-12-05"),   // issued in November, paid in December
  inv(2, "maria", "2026-12-03", 2030, "paid", "2026-12-15"),
  inv(3, "maria", "2026-12-20", 300, "sent"),
  inv(4, "hotel", "2026-12-10", 1260, "sent"),
  inv(5, "hotel", "2026-11-02", 800, "sent"),                 // still owed from November
  inv(6, "hotel", "2026-12-11", 999, "draft"),                // drafts do not count
  inv(7, "hotel", "2026-12-12", 700, "void"),                 // voids do not count
  inv(8, "maria", "2026-12-14", 100, "paid", "2026-12-14", "USD"),
];

const s = monthSummary(all, "2026-12", "AWG");
eq("December invoiced (sent and paid, issued in the month)", s.invoiced, 2030 + 300 + 1260);
eq("December collected (paid in the month, whenever issued)", s.collected, 500 + 2030);
eq("still owed at the end of December", s.owed, 300 + 1260 + 800);
eq("counts", [s.invoices, s.paidCount], [3, 2]);
eq("by client, busiest first", s.byClient.map((r) => [r.client_id, r.invoiced, r.collected, r.owed]), [["maria", 2330, 2530, 300], ["hotel", 1260, 0, 2060]]);
const nov = monthSummary(all, "2026-11", "AWG");
eq("November: invoice 1 was still owed at the end of November", [nov.invoiced, nov.collected, nov.owed], [1300, 0, 1300]);
eq("another currency stays apart", monthSummary(all, "2026-12", "USD").invoiced, 100);
eq("currencies of the month, the own one first", currenciesIn(all, "2026-12", "AWG"), ["AWG", "USD"]);
eq("an empty month still shows the own currency", currenciesIn([], "2026-12", "AWG"), ["AWG"]);

const st = statementFor(all, "maria", "2026-12", "AWG", invoiceNo);
eq("Maria brought forward the November invoice", st.previous, 500);
eq("entries in date order with a running balance", st.entries.map((e) => [e.date, e.text, e.balance]), [["2026-12-03", "Invoice 0002", 2530], ["2026-12-05", "Payment, invoice 0001", 2030], ["2026-12-15", "Payment, invoice 0002", 0], ["2026-12-20", "Invoice 0003", 300]]);
eq("closing balance is what she owes", [st.charged, st.paid, st.closing], [2330, 2530, 300]);
eq("closing equals what the summary says she owes", st.closing, s.byClient.find((r) => r.client_id === "maria")!.owed);
const sh = statementFor(all, "hotel", "2026-12", "AWG", invoiceNo);
eq("the hotel owes November's and December's", [sh.previous, sh.closing], [800, 2060]);
eq("a client with nothing has an empty statement", statementFor(all, "nobody", "2026-12", "AWG", invoiceNo), { client_id: "nobody", ym: "2026-12", currency: "AWG", previous: 0, entries: [], charged: 0, paid: 0, closing: 0 });

async function main() {
  const biz = { name: "Cool Breeze AC", phone: "+297 555 0100", email: "hi@coolbreeze.aw", address: "Oranjestad", pay: "Aruba Bank 123456" };
  const a = await buildStatementPdf({ business: biz, client: { name: "Maria Croes", address: "Wayaca 12" }, statement: st });
  eq("a statement PDF is made", [String.fromCharCode(...a.slice(0, 5)), (await PDFDocument.load(a)).getPageCount()], ["%PDF-", 1]);
  const empty = await buildStatementPdf({ business: biz, client: { name: "Nobody" }, statement: statementFor(all, "nobody", "2026-12", "AWG", invoiceNo) });
  eq("an empty statement still makes a PDF", (await PDFDocument.load(empty)).getPageCount(), 1);
  const r = await buildMonthReportPdf({ business: biz, ym: "2026-12", summaries: [s, monthSummary(all, "2026-12", "USD")], names: { maria: "Maria Croes", hotel: "Hotel Aruba Sun" } });
  eq("a month report PDF is made", (await PDFDocument.load(r)).getPageCount(), 1);
  if (fail) process.exit(1);
  console.log("revenue logic ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
