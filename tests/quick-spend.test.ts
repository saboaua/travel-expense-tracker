import { AREA_PREFIX, filterHouse, groupByCategory, quickCategoryList, houseTarget, houseSpends, houseTotalUsd, parseAmount, quickSpends, recentNames, summarizeSpends, type SpendRow } from "../src/lib/personal/quick-spend";
import { withLinkedTotals } from "../src/lib/offline-personal";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};
const row = (id: string, merchant: string | null, amount: number, date: string, category = "Other", extra: Partial<SpendRow> = {}): SpendRow => ({ id, merchant, amount, currency: "AWG", amount_usd: amount / 2, category, expense_date: date, ...extra });

eq([parseAmount("4.5"), parseAmount("4,50"), parseAmount(""), parseAmount("-2"), parseAmount("abc"), parseAmount("0")], [4.5, 4.5, null, null, null, null], "amounts are read with a comma or a dot, and zero or negative is refused");
eq(summarizeSpends([{ amount: 4.5, currency: "AWG" }, { amount: "3", currency: "AWG" }, { amount: 10, currency: "USD" }]), { total: 25.4, currency: "AWG", count: 3, skipped: 0 }, "the month total is in the most-used currency and counts every spend, converted at the peg");
eq(summarizeSpends([{ amount: 10, currency: "USD" }, { amount: 17.9, currency: "AWG" }, { amount: 5, currency: "EUR", amount_usd: 5.5 }, { amount: 7, currency: "XYZ" }]), { total: 45.65, currency: "AWG", count: 4, skipped: 1 }, "another currency uses its USD amount, and one with none is counted as skipped");
eq(summarizeSpends([]), null, "no spends, no total");

const rs = [row("1", "Coffee", 4.5, "2026-11-10", "Coffee & snacks"), row("2", "coffee", 5, "2026-11-12", "Street food"), row("3", "Peanuts", 3, "2026-11-09", "Street food"), row("4", null, 9, "2026-11-08")];
eq(recentNames(rs).map((n) => [n.name, n.category, n.amount]), [["Coffee", "Street food", 5], ["Peanuts", "Street food", 3]], "recent names: most used first, with the last category and amount, blanks skipped");

const house = [
  row("h1", "Sliding door mechanism", 86, "2026-11-12", "House"),
  row("h2", "Door lock", 54.5, "2026-11-03", "House"),
  row("h3", "Faucet", 120, "2026-10-21", "House", { project_id: "p1" }),
  row("h4", "Paint", 98, "2026-10-18", "Other", { project_id: "p1" }),
  row("h5", "Old lamp", 20, "2025-12-30", "House"),
  row("h6", "Coffee", 4.5, "2026-11-10", "Coffee & snacks"),
];
const y = houseSpends(house, "2026");
eq(y.map((r) => r.id), ["h1", "h2", "h3", "h4"], "House list: this year only, House or attached to a project, newest first");
eq(houseTotalUsd(y), 179.25, "the House total adds the USD amounts");
eq([filterHouse(y, "all").length, filterHouse(y, "none").map((r) => r.id), filterHouse(y, "p1").map((r) => r.id)], [4, ["h1", "h2"], ["h3", "h4"]], "filters: all, no project, one project");

const projects = [{ id: "p1", personal_expenses: [{ amount_usd: 10 }] }, { id: "p2", personal_expenses: [] }];
const merged = withLinkedTotals(projects, [{ project_id: "p1", amount_usd: 60 }, { project_id: "p1", amount_usd: 49 }]);
eq([merged[0].personal_expenses?.length, merged[0].personal_expenses?.reduce((s, e) => s + Number(e.amount_usd), 0), merged[1].personal_expenses?.length], [3, 119, 0], "attached spends count in the project's total and number");
eq(withLinkedTotals(projects, []), projects, "no attached spends leaves the projects as they are");

const withArea: SpendRow[] = [
  row("a1", "Tile grout", 38, "2026-10-09", "House", { house_area: "Bathroom" }),
  row("a2", "Roof sealant", 113.5, "2026-09-02", "Other", { house_area: "Roof" }),
  row("a3", "Door lock", 54.5, "2026-11-03", "House"),
  row("a4", "Faucet", 120, "2026-10-21", "House", { project_id: "p1" }),
];
const ya = houseSpends(withArea, "2026");
eq(ya.length, 4, "a spend with an area counts as House even when its category is Other");
eq(filterHouse(ya, `${AREA_PREFIX}Bathroom`).map((r) => r.id), ["a1"], "filter by an area");
eq(filterHouse(ya, "none").map((r) => r.id), ["a3"], "no project and no area is the loose repairs");
eq([houseTarget(""), houseTarget("p1"), houseTarget("area:Roof")], [{}, { project_id: "p1" }, { house_area: "Roof" }], "the dropdown value becomes a project or an area");

const mixed = [row("q1", "Coffee", 10, "2026-11-02"), row("h1", "Door", 90, "2026-11-03", "House"), row("h2", "Grout", 20, "2026-11-04", "Other", { house_area: "Bathroom" }), row("h3", "Paint", 30, "2026-11-05", "Other", { project_id: "p1" })];
eq(quickSpends(mixed).map((r) => r.id), ["q1"], "house costs (category, area or project) are left out of Quick spend");
eq(summarizeSpends(quickSpends(mixed), "AWG")?.total, 10, "the Quick spend total no longer includes house costs");
eq(summarizeSpends(quickSpends([mixed[1]]), "AWG"), null, "only house costs: Quick spend shows nothing");

// grouped by category: the numbers from the November screenshot
const nov = [
  { amount: 50, currency: "AWG", category: "Street food", id: "1" }, { amount: 98.2, currency: "AWG", category: "Street food", id: "2" },
  { amount: 303, currency: "AWG", category: "Other", id: "3" }, { amount: 10, currency: "AWG", category: "Coffee & snacks", id: "4" },
  { amount: 50, currency: "AWG", category: "Street food", id: "5" }, { amount: 40, currency: "AWG", category: "Coffee & snacks", id: "6" },
];
const g = groupByCategory(nov, "AWG");
eq(g.map((x) => [x.category, x.total, x.count, x.share]), [["Other", 303, 1, 55], ["Street food", 198.2, 3, 36], ["Coffee & snacks", 50, 2, 9]], "groups are biggest first with total, count and share");
eq(g.reduce((t, x) => t + x.total, 0), 551.2, "the groups add up to the month total");
eq(g[1].rows.map((r) => r.id), ["1", "2", "5"], "a group keeps its spends in the order given");
eq(groupByCategory([{ amount: 10, currency: "USD", category: "Other" }, { amount: 17.9, currency: "AWG", category: "Other" }], "AWG")[0].total, 35.8, "other currencies are converted into the month currency");
eq(groupByCategory([{ amount: 5, currency: "AWG", category: "" }])[0].category, "Other", "no category counts as Other");
eq(groupByCategory(null), [], "nothing to group");

// the category buttons: the admin list, with House and Other always there
eq(quickCategoryList(null), ["Coffee & snacks", "Street food", "Transport", "Personal care", "House", "Other"], "no admin list: the built-in six");
eq(quickCategoryList([]), ["Coffee & snacks", "Street food", "Transport", "Personal care", "House", "Other"], "an empty list is the built-in six too");
eq(quickCategoryList(["Transport", "Pharmacy", "Transport"]), ["Transport", "Pharmacy", "House", "Other"], "the admin order is kept, duplicates dropped, House and Other added");
eq(quickCategoryList(["Pharmacy", "House", "Other"]), ["Pharmacy", "House", "Other"], "House and Other keep the admin's place when they are listed");
eq(quickCategoryList(["Transport", "House", "Other"], "Street food"), ["Transport", "House", "Other", "Street food"], "a spend being changed keeps its own category");
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("quick-spend: all checks passed");

// The categories used most are the one-tap buttons
import { topCategories } from "../src/lib/personal/quick-spend";
{
  const r = (category: string, expense_date: string) => ({ id: category + expense_date, merchant: null, amount: 1, currency: "AWG", category, expense_date });
  const top = topCategories([r("Food", "2026-12-01"), r("Food", "2026-12-02"), r("Transport", "2026-12-03"), r("House", "2026-11-03"), r("", "2026-12-03")], 2);
  if (JSON.stringify(top) !== JSON.stringify(["Food", "Transport"])) { console.error("FAIL top categories", top); process.exit(1); }
}
