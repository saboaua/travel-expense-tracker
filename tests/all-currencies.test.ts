import assert from "node:assert/strict";
import { convertToLocal } from "../src/lib/personal/all-currencies";
import { monthlyTotals, categoryTotals } from "../src/lib/personal/grocery";

const rec = (id: string, total: number, currency: string) => ({ id, purchase_date: "2026-12-03", total, currency });
const rates = { EUR: 1.1 };
const r = [rec("a", 100, "USD"), rec("b", 50, "AWG"), rec("c", 10, "EUR"), rec("d", 5, "XYZ")];
const items = [
  { receipt_id: "a", category: "Clothes", name: "Shirt", normalized_name: "shirt", line_total: 60 },
  { receipt_id: "a", category: "Home", name: "Lamp", normalized_name: "lamp", line_total: 40 },
  { receipt_id: "d", category: "Other", name: "X", normalized_name: "x", line_total: 5 },
];
const out = convertToLocal(r, items, rates);
assert.equal(out.skipped, 1, "no rate: left out, not zero");
assert.equal(out.receipts.length, 3);
assert.equal(out.receipts[0].total, 179, "100 USD at 1.79");
assert.equal(out.receipts[1].total, 50, "AWG stays");
assert.equal(out.receipts[2].total, 19.69, "10 EUR via USD");
assert.deepEqual(out.receipts[0].original, { total: 100, currency: "USD" });
assert.equal(monthlyTotals(out.receipts, "AWG")[0].total, 248.69);
const cats = categoryTotals(out.receipts, out.items, "2026-12", "AWG");
assert.equal(Math.round(cats.reduce((s, c) => s + c.total, 0) * 100) / 100, 179, "lines add up to their receipt");
assert.equal(out.items.length, 2, "lines of a skipped receipt are dropped");
console.log("all-currencies ok");
