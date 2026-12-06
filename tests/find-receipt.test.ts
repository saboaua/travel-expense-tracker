import { cleanTerm, expenseHit, groceryHit, mergeHits, spendHit } from "../src/lib/personal/find-receipt";
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.error("FAIL", m, JSON.stringify(a), "!=", JSON.stringify(b)); process.exit(1); } };

eq(cleanTerm("  pool, (x)% "), "pool x", "filter characters are removed");
const base = { id: "1", store: "Pool Depot", purchase_date: "2026-11-02", total: "120.5", currency: "AWG" };
eq(groceryHit({ ...base, area: "groceries" }, {}).href, "/personal/groceries/1", "grocery link");
eq(groceryHit({ ...base, area: "shopping" }, {}).href, "/personal/shopping/1", "shopping link");
eq(groceryHit({ ...base, area: "other", type_id: "t" }, { t: "Pets" }).where, "Pets", "type name");
eq(groceryHit({ ...base, area: "other", type_id: "t" }, {}).href, "/personal/types/t/1", "type link");
eq(groceryHit({ ...base, area: "other", type_id: null }, {}).href, "/personal/groceries/1", "a deleted type falls back to groceries");
eq(expenseHit({ id: "e", project_id: "p", merchant: "Pool shop", amount: 5, currency: "USD", expense_date: "2026-11-03" }, { name: "House", kind: "home_project" }).href, "/personal/projects/p", "project link");
eq(expenseHit({ id: "e", project_id: "p", merchant: null, amount: 5, currency: "USD", expense_date: "2026-11-03" }, { name: "Spain", kind: "personal_trip" }).href, "/personal/travel/p", "trip link");
eq(spendHit({ id: "s", merchant: null, notes: "pool chlorine", amount: 9, currency: "AWG", expense_date: "2026-11-04" }, undefined).href, "/personal/spend", "quick spend link");
const a = groceryHit({ ...base, area: "groceries" }, {});
eq(mergeHits([[a], [a, { ...a, key: "x", date: "2026-12-01" }]]).map((h) => h.key), ["x", "g:1"], "newest first, no duplicates");

import { dayRange, moveFields } from "../src/lib/personal/find-receipt";
eq(moveFields("shopping"), { area: "shopping", type_id: null }, "move to shopping");
eq(moveFields("type:abc"), { area: "other", type_id: "abc" }, "move to a type");
eq(moveFields("groceries"), { area: "groceries", type_id: null }, "move to groceries");
{ const r = dayRange("2026-12-06"); eq(new Date(r.to).getTime() - new Date(r.from).getTime() > 0, true, "day range runs forward"); }
import { businessHit, documentHit } from "../src/lib/personal/find-receipt";
eq(businessHit({ id: "b", trip_id: "t", merchant: "Pool Depot", amount: "12", currency: null, expense_date: "2026-12-06" }, { name: "Miami" }).href, "/trips/t", "business expense opens its trip");
eq([documentHit({ id: "d", title: "Pool receipt", created_at: "2026-12-06T10:00:00Z" }).amount, documentHit({ id: "d", title: null, kind: "passport" }).title], [null, "passport"], "a document has no amount");
console.log("ok find-receipt");
