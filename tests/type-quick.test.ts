import { spendBelongsToType, typeQuickSpends } from "../src/lib/personal/type-quick";
let fails = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.error("FAIL", m, a, b); } };
eq(spendBelongsToType("Food", "Food"), true, "food on food");
eq(spendBelongsToType("Street food", "Food & dining"), true, "street food on food & dining");
eq(spendBelongsToType("Personal care", "Personal care"), true, "same name");
eq(spendBelongsToType("Transport", "Food"), false, "transport not food");
eq(spendBelongsToType("Food", "Pets"), false, "food not pets");
const r = typeQuickSpends([
  { id: "1", merchant: "Veg", amount: 40, currency: "AWG", category: "Food", expense_date: "2026-12-05" },
  { id: "2", merchant: "Old", amount: 10, currency: "AWG", category: "Food", expense_date: "2026-11-05" },
  { id: "3", merchant: "Cut", amount: 40, currency: "AWG", category: "Personal care", expense_date: "2026-12-05" },
  { id: "4", merchant: "X", amount: 5, currency: "EUR", category: "Food", expense_date: "2026-12-06" },
], "Food", "2026-12", "AWG");
eq(r.rows.map((x) => x.id), ["4", "1"], "month rows, newest first");
eq(r.total, 40, "total");
eq(r.skipped, 1, "unconvertible counted");
if (fails) process.exit(1);
console.log("type-quick ok");
