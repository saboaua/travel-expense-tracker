import { receiptFlags } from "../src/lib/receipt-review";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { failed++; console.log(`FAIL ${msg}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); } else console.log(`PASS ${msg}`); };

const read = (price: number, store: string | null = "Ling and Sons") => ({ store, currency: "AWG", country: "AW", rows: [{ product: "Coca-Cola 330 ml", price, unit: null }] });
const usual = new Map([["cocacola330ml", [1.8, 1.85, 1.9]]]);
// find the real product key the importer makes, so the test does not depend on how keys are spelled
import { toImportRows } from "../src/lib/receipt-batch";
const key = toImportRows(read(1.85), "AW").rows[0].product_key;
const existing = new Map([[key, [1.8, 1.85, 1.9]]]);
void usual;

eq(receiptFlags(read(1.85), existing, true), { unknownStore: false, farOff: 0, noPrices: false, clean: true }, "a known shop and a usual price is clean");
eq(receiptFlags(read(1.85), existing, false).clean, false, "a new shop needs a look");
eq(receiptFlags(read(1.85), existing, false).unknownStore, true, "a new shop is flagged");
eq(receiptFlags(read(18.5), existing, true), { unknownStore: false, farOff: 1, noPrices: false, clean: false }, "a price ten times the usual needs a look");
eq(receiptFlags({ ...read(1.85), rows: [] }, existing, true).noPrices, true, "no prices is flagged");
eq(receiptFlags(read(1.85, null), existing, true).clean, false, "no shop name is never clean");
eq(receiptFlags(read(18.5), new Map(), true).clean, true, "with nothing to compare to, a price cannot be judged far off");

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("receipt-review: all checks passed");
