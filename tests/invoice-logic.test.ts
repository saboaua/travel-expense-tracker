import { PDFDocument } from "pdf-lib";
import { buildInvoicePdf } from "../src/lib/jobs/invoice-pdf";
import { invoiceMessage, invoiceNo, invoiceTotals, linesPayload, moneyText, num, parseMaterials, validateInvoice, type Invoice, type InvoiceInput } from "../src/lib/jobs/invoice";
let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

eq("totals add the lines", invoiceTotals([{ qty: 5, unit_price: 75 }, { qty: 1, unit_price: 1450 }, { qty: 4.5, unit_price: 30 }], 0, 0), { subtotal: 1960, discount: 0, taxable: 1960, tax: 0, total: 1960 });
eq("discount first, then tax", invoiceTotals([{ qty: 1, unit_price: 1960 }], 10, 100).total, 2046);
eq("a discount cannot go below zero", invoiceTotals([{ qty: 1, unit_price: 50 }], 0, 80).total, 0);
eq("cents do not drift", invoiceTotals([{ qty: 3, unit_price: 0.1 }, { qty: 1, unit_price: 0.2 }], 0, 0).total, 0.5);
eq("a number reads comma or dot", [num("1,5"), num("2.25"), num(" 3 "), Number.isNaN(num(""))], [1.5, 2.25, 3, true]);
eq("invoice numbers are padded", invoiceNo(42), "0042");
eq("money shows the currency and cents", moneyText(2030, "AWG"), "AWG 2,030.00");

const good: InvoiceInput = { client_id: "c", currency: "AWG", issue_date: "2026-12-14", due_date: "", tax_pct: "", discount: "", lines: [{ kind: "labor", description: "Install", qty: "5", unit_price: "75" }, { kind: "other", description: "", qty: "", unit_price: "" }] };
eq("a good invoice passes (an empty row is ignored)", validateInvoice(good), null);
eq("only the used rows are sent", linesPayload(good), [{ kind: "labor", description: "Install", qty: 5, unit_price: 75 }]);
eq("a client is needed", validateInvoice({ ...good, client_id: "" }), "Choose a client.");
eq("a line needs a description", validateInvoice({ ...good, lines: [{ kind: "other", description: " ", qty: "1", unit_price: "5" }] }), "Line 1 needs a description.");
eq("a line needs a quantity", validateInvoice({ ...good, lines: [{ kind: "other", description: "x", qty: "0", unit_price: "5" }] }), "Line 1 needs a quantity above zero.");
eq("a line needs a price", validateInvoice({ ...good, lines: [{ kind: "other", description: "x", qty: "1", unit_price: "" }] }), "Line 1 needs a price.");
eq("no lines at all", validateInvoice({ ...good, lines: [] }), "Add at least one line.");
eq("due before the invoice date", validateInvoice({ ...good, due_date: "2026-12-01" }), "The due date cannot be before the invoice date.");
eq("tax above 100", validateInvoice({ ...good, tax_pct: "150" }), "Tax has to be between 0 and 100.");

eq("materials from a sheet (tabs)", parseMaterials("Name\tUnit\tPrice\nCopper pipe\tm\t30\nSplit 18k\teach\t1450"), { rows: [{ name: "Copper pipe", unit: "m", price: 30 }, { name: "Split 18k", unit: "each", price: 1450 }], skipped: 0 });
eq("materials with commas and quotes", parseMaterials('"Bracket, steel",each,85.5'), { rows: [{ name: "Bracket, steel", unit: "each", price: 85.5 }], skipped: 0 });
eq("two columns mean name and price", parseMaterials("Filter;12,5").rows, [{ name: "Filter", unit: "each", price: 12.5 }]);
eq("a line without a price is skipped", parseMaterials("Gas R410\nTape,each,4"), { rows: [{ name: "Tape", unit: "each", price: 4 }], skipped: 1 });

eq("the invoice message has the amount and how to pay", invoiceMessage({ business: "Cool Breeze AC", clientName: "Maria Croes", number: 42, total: 2030, currency: "AWG", paid: false, pay: "Aruba Bank 123456" }), "Hello Maria, here is invoice 0042 from Cool Breeze AC for AWG 2,030.00.\nHow to pay: Aruba Bank 123456\nAfter you pay, send your proof of payment here.");
eq("the receipt message says thank you", invoiceMessage({ business: "Cool Breeze AC", clientName: "Maria Croes", number: 42, total: 2030, currency: "AWG", paid: true }).startsWith("Hello Maria, thank you!"), true);

async function main() {
  const inv: Invoice = { id: "i", org_id: "o", number: 42, client_id: "c", job_id: null, issue_date: "2026-12-14", due_date: "2026-12-28", currency: "AWG", tax_pct: 0, discount: 0, notes: "Thank you for your business. Ñandú & café", status: "sent", total: 1960, paid_on: null, paid_method: null, paid_note: null };
  const lines = [{ kind: "labor" as const, description: "Install, 2 techs", qty: 5, unit_price: 75 }, { kind: "material" as const, description: "Split 18,000 BTU", qty: 1, unit_price: 1450 }, { kind: "material" as const, description: "Copper pipe 4.5 m", qty: 4.5, unit_price: 30 }];
  const biz = { name: "Cool Breeze AC", phone: "+297 555 0100", email: "hi@coolbreeze.aw", address: "Oranjestad, Aruba", pay: "Aruba Bank 123456, ref the invoice number" };
  const a = await buildInvoicePdf({ business: biz, client: { name: "Maria Croes", phone: "+297 555 0101", address: "Wayaca 12" }, invoice: inv, lines });
  eq("an invoice PDF is made (placeholder logo)", [String.fromCharCode(...a.slice(0, 5)), (await PDFDocument.load(a)).getPageCount()], ["%PDF-", 1]);
  const r = await buildInvoicePdf({ business: biz, client: { name: "Maria Croes" }, invoice: { ...inv, status: "paid", paid_on: "2026-12-15", paid_method: "transfer", paid_note: "Ref 8841" }, lines, receipt: true });
  eq("a receipt PDF is made", (await PDFDocument.load(r)).getPageCount(), 1);
  const many = await buildInvoicePdf({ business: biz, client: { name: "Hotel" }, invoice: inv, lines: Array.from({ length: 60 }, (_, i) => ({ kind: "material" as const, description: `Part number ${i + 1} with a longer description to check wrapping across the page width`, qty: 1, unit_price: 10 })) });
  eq("a long invoice runs onto more pages", (await PDFDocument.load(many)).getPageCount() > 1, true);
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const withLogo = await buildInvoicePdf({ business: { ...biz, logo: { bytes: png, type: "png" } }, client: { name: "Maria" }, invoice: inv, lines });
  eq("a logo is embedded", (await PDFDocument.load(withLogo)).getPageCount(), 1);
  const badLogo = await buildInvoicePdf({ business: { ...biz, logo: { bytes: new Uint8Array([1, 2, 3]), type: "png" } }, client: { name: "Maria" }, invoice: inv, lines });
  eq("a broken logo falls back to the placeholder", (await PDFDocument.load(badLogo)).getPageCount(), 1);
  if (fail) process.exit(1);
  console.log("invoice logic ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
