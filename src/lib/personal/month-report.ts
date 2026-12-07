import type { SupabaseClient } from "@supabase/supabase-js";
import { PERSONAL_SPEND_COLS, PERSONAL_SPEND_COLS_BASE, PERSONAL_SPEND_COLS_MID, withColumnFallback3 } from "@/lib/columns";
import { isHouseSpend, round2, type SpentArea } from "@/lib/personal/budget";
import { fetchMonthInputs } from "@/lib/personal/budget-data";
import { fetchShoppingList } from "@/lib/personal/item-rules";
import { CATEGORY_LABEL, KIND_LABEL, type FixedLine } from "@/lib/personal/fixed-costs";
import { convert, type BudgetCurrency } from "@/lib/personal/money";
import { kindLabel } from "@/lib/personal/utilities";
import { isFoodName } from "@/lib/receipt-types";
import { MAIN_CATEGORIES, mainOf, type MainCategory } from "@/lib/personal/main-categories";

/** Every expense of one month, one line each, counted by the same rules as "Where it goes" and the budget. */

export type MonthRaw = {
  receipts: { id: string; store: string | null; purchase_date: string; total: number | string; currency: string; area?: string | null; type_name?: string | null }[];
  /** receipt lines in a shopping category: they count under Shopping and come out of that receipt's Groceries */
  shopItems: { receipt_id: string; name: string; category: string | null; line_total: number | string; purchase_date: string; store: string | null; currency: string; /** the name of your own category it is in (Pets): it shows under that, not under Shopping */ type_name?: string | null }[];
  utilities: { kind: string; provider: string | null; paid_on: string; amount_usd: number | string | null }[];
  spends: { merchant: string | null; category: string; expense_date: string; amount: number | string; currency: string; amount_usd?: number | string | null; project_id?: string | null; house_area?: string | null }[];
  /** fill-ups of the car (optional: older callers have none) */
  fuel?: { fill_date: string; station: string | null; amount: number | string; currency: string; amount_usd?: number | string | null }[];
  projectExpenses: { merchant: string | null; category: string | null; expense_date: string; amount_usd: number | string | null; project_name: string }[];
  savings: { amount: number; currency: string }[];
  fixed: FixedLine[];
  /** which main category each of your own categories sits under (optional) */
  typeMains?: { name: string; main: string | null }[];
};

export type MonthLine = { date: string; area: string; name: string; category: string; amount: number };

export const AREA_NAME: Record<SpentArea | "loans" | "insurances" | "cards" | "gambling", string> = {
  groceries: "Groceries", shopping: "Shopping", utilities: "Utilities", quick: "Quick spend", fuel: "Fuel", house: "House & repairs", savings: "Savings",
  loans: CATEGORY_LABEL.loans, insurances: CATEGORY_LABEL.insurances, cards: CATEGORY_LABEL.cards, gambling: CATEGORY_LABEL.gambling,
};

/**
 * The topic a line belongs to, so the month reads as where the money went and not as which screen it was typed on:
 * eating out is Food whether it came from a Wendy's receipt or a quick spend at a food truck, fuel and Transport are one,
 * and a project (Pool) shows under its own name. Groceries, Shopping and the bills keep their names.
 */
export function topicOf(line: { area: string; category: string }): string {
  const area = line.area, cat = (line.category || "").trim();
  if (area === AREA_NAME.quick) { if (isFoodName(cat)) return "Food"; if (/^transport/i.test(cat)) return "Transport"; return cat && cat.toLowerCase() !== "other" ? cat : "Other spending"; }
  if (area === AREA_NAME.fuel) return "Transport";
  // a shopping line shows under its own category (Pool, Clothing, Electronics) so the cost of Pool is visible
  if (area === AREA_NAME.shopping) return cat && !["shopping", "other"].includes(cat.toLowerCase()) ? cat : "Shopping";
  if (area === AREA_NAME.house) return !cat || cat.toLowerCase() === "house" ? AREA_NAME.house : cat;
  if (!Object.values(AREA_NAME).includes(area)) return isFoodName(area) ? "Food" : area; // one of your own receipt types
  return area;
}

/**
 * The main category and sub-category a line belongs to: Food (Groceries, Eating out), Shopping (Clothing...), Home (Pool, Tools, a project),
 * Transport (Fuel), Bills (Utilities, loans, insurance)... The same answer wherever the line was typed, so "where it goes" adds up by what it was for.
 */
export function mainLine(line: { area: string; category: string }, rows?: { name: string; main?: string | null }[] | null): { main: MainCategory; sub: string } {
  const area = line.area, cat = (line.category || "").trim();
  const known = (n: string) => mainOf(n, rows);
  if (area === AREA_NAME.groceries) return { main: "Food", sub: "Groceries" };
  if (area === AREA_NAME.quick) { const sub = cat && cat.toLowerCase() !== "other" ? cat : "Other"; return { main: known(sub), sub }; }
  if (area === AREA_NAME.fuel) return { main: "Transport", sub: "Fuel" };
  if (area === AREA_NAME.shopping) { const sub = cat && cat.toLowerCase() !== "other" ? cat : "Shopping"; return { main: known(sub), sub }; }
  if (area === AREA_NAME.house) return { main: "Home", sub: !cat || cat.toLowerCase() === "house" ? AREA_NAME.house : cat };
  if (area === AREA_NAME.utilities) return { main: "Bills", sub: "Utilities" };
  if (area === AREA_NAME.savings) return { main: "Savings & other", sub: "Savings" };
  if (area === AREA_NAME.gambling) return { main: "Leisure", sub: "Gambling" };
  if (area === AREA_NAME.loans || area === AREA_NAME.insurances || area === AREA_NAME.cards) return { main: "Bills", sub: area };
  // one of your own receipt types: Food & dining is Eating out under Food, Health under Health & care...
  return { main: known(area), sub: isFoodName(area) ? "Eating out" : area };
}

export type MainTotal = { main: MainCategory; total: number; subs: [string, number][] };

export function monthReport(raw: MonthRaw, currency: BudgetCurrency, month: string): { lines: MonthLine[]; byArea: [string, number][]; byTopic: [string, number][]; byMain: MainTotal[]; total: number; uncounted: number } {
  const lines: MonthLine[] = [];
  let uncounted = 0;
  const add = (area: keyof typeof AREA_NAME, date: string, name: string, category: string, v: number | null) => {
    if (v == null || !Number.isFinite(v)) { uncounted++; return; }
    lines.push({ date, area: AREA_NAME[area], name, category, amount: round2(v) });
  };
  const shopByReceipt = new Map<string, number>();
  for (const x of raw.shopItems) {
    const v = convert(Number(x.line_total), x.currency, currency);
    if (v == null) continue;
    shopByReceipt.set(x.receipt_id, (shopByReceipt.get(x.receipt_id) ?? 0) + v);
    if (x.type_name) { if (v != null) lines.push({ date: x.purchase_date, area: x.type_name, name: x.name, category: x.type_name, amount: round2(v) }); }
    else add("shopping", x.purchase_date, x.name, x.category || "Shopping", v);
  }
  for (const r of raw.receipts) {
    const t = convert(Number(r.total), r.currency, currency);
    if (r.area === "other" && r.type_name) {
      // a receipt of one of your own types counts under that type's name
      if (t == null) uncounted++; else lines.push({ date: r.purchase_date, area: r.type_name, name: r.store || `${r.type_name} receipt`, category: r.type_name, amount: round2(t) });
      continue;
    }
    add("groceries", r.purchase_date, r.store || "Grocery receipt", "Groceries", t == null ? null : t - (shopByReceipt.get(r.id) ?? 0));
  }
  for (const u of raw.utilities) add("utilities", u.paid_on, [kindLabel(u.kind), u.provider].filter(Boolean).join(" - "), "Utilities", convert(Number(u.amount_usd) || 0, "USD", currency));
  for (const s of raw.spends) add(isHouseSpend(s) ? "house" : "quick", s.expense_date, s.merchant || s.category, s.category, convert(Number(s.amount), s.currency, currency, s.amount_usd == null ? null : Number(s.amount_usd)));
  for (const f of raw.fuel ?? []) add("fuel", f.fill_date, f.station || "Fuel fill-up", "Fuel", convert(Number(f.amount), f.currency, currency, f.amount_usd == null ? null : Number(f.amount_usd)));
  for (const p of raw.projectExpenses) add("house", p.expense_date, p.merchant || p.project_name, p.project_name, convert(Number(p.amount_usd) || 0, "USD", currency));
  for (const s of raw.savings) add("savings", month, "Savings plan", "Savings", convert(Number(s.amount), s.currency, currency));
  for (const f of raw.fixed) add(f.category, month, KIND_LABEL[f.kind], CATEGORY_LABEL[f.category], convert(f.amount, f.currency, currency));
  // groceries a receipt had only in shopping lines leave a zero line behind; drop those
  const kept = lines.filter((l) => !(l.area === AREA_NAME.groceries && Math.abs(l.amount) < 0.005));
  kept.sort((a, b) => a.date.localeCompare(b.date) || a.area.localeCompare(b.area));
  const by = new Map<string, number>();
  for (const l of kept) by.set(l.area, (by.get(l.area) ?? 0) + l.amount);
  const byArea = [...by.entries()].map(([k, v]) => [k, round2(v)] as [string, number]).sort((a, b) => b[1] - a[1]);
  const topics = new Map<string, number>();
  for (const l of kept) { const t = topicOf(l); topics.set(t, (topics.get(t) ?? 0) + l.amount); }
  const byTopic = [...topics.entries()].map(([k, v]) => [k, round2(v)] as [string, number]).sort((a, b) => b[1] - a[1]);
  const mains = new Map<MainCategory, Map<string, number>>();
  for (const l of kept) { const m = mainLine(l, raw.typeMains); const sub = mains.get(m.main) ?? new Map<string, number>(); sub.set(m.sub, (sub.get(m.sub) ?? 0) + l.amount); mains.set(m.main, sub); }
  const byMain: MainTotal[] = [...mains.entries()].map(([main, sub]) => {
    const subs = [...sub.entries()].map(([k, v]) => [k, round2(v)] as [string, number]).sort((a, b) => b[1] - a[1]);
    return { main, total: round2(subs.reduce((t, [, v]) => t + v, 0)), subs };
  }).sort((a, b) => b.total - a.total || MAIN_CATEGORIES.indexOf(a.main) - MAIN_CATEGORIES.indexOf(b.main));
  return { lines: kept, byArea, byTopic, byMain, total: round2(byArea.reduce((t, [, v]) => t + v, 0)), uncounted };
}

const monthEnd = (monthStart: string) => {
  const y = Number(monthStart.slice(0, 4)), m = Number(monthStart.slice(5, 7));
  return `${monthStart.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

/** What the month holds, line by line. Any part that cannot be read counts as nothing. */
export async function fetchMonthRaw(supabase: SupabaseClient, monthStart: string, userId: string): Promise<MonthRaw> {
  const end = monthEnd(monthStart);
  const inputs = await fetchMonthInputs(supabase, monthStart, userId);
  const shopList = await fetchShoppingList(supabase);
  const [rc, ut, sp, pr, fu] = await Promise.all([
    withColumnFallback3((cols) => supabase.from("grocery_receipts").select(cols).eq("user_id", userId).gte("purchase_date", monthStart).lte("purchase_date", end).limit(2000), "id, store, purchase_date, total, currency, prices_only, area, type_id", "id, store, purchase_date, total, currency, prices_only", "id, store, purchase_date, total, currency"),
    supabase.from("utility_bills").select("kind, provider, paid_on, amount_usd").eq("user_id", userId).gte("paid_on", monthStart).lte("paid_on", end).limit(500),
    withColumnFallback3((cols) => supabase.from("personal_spends").select(cols).eq("user_id", userId).gte("expense_date", monthStart).lte("expense_date", end).limit(2000), PERSONAL_SPEND_COLS, PERSONAL_SPEND_COLS_MID, PERSONAL_SPEND_COLS_BASE),
    supabase.from("personal_projects").select("id, name").eq("user_id", userId).eq("kind", "home_project").limit(500),
    supabase.from("fuel_fillups").select("fill_date, station, amount, currency, amount_usd").eq("user_id", userId).gte("fill_date", monthStart).lte("fill_date", end).limit(500),
  ]);
  let typeRows = await supabase.from("receipt_types").select("id, name, main").eq("user_id", userId).limit(100);
  if (typeRows.error) typeRows = await supabase.from("receipt_types").select("id, name").eq("user_id", userId).limit(100) as unknown as typeof typeRows;
  const typeList = typeRows.error ? [] : ((typeRows.data ?? []) as unknown as { id: string; name: string; main?: string | null }[]);
  const typeNames = new Map(typeList.map((t) => [t.id, t.name] as const));
  const receipts = ((rc.data ?? []) as unknown as (MonthRaw["receipts"][number] & { prices_only?: boolean | null; type_id?: string | null })[]).filter((r) => !r.prices_only).map((r) => ({ ...r, type_name: r.area === "other" && r.type_id ? typeNames.get(r.type_id) ?? null : null }));
  // lines in one of your own categories (Pets, Automotive) are read the same way as shopping lines
  const isShop = new Set(shopList.map((n) => n.trim().toLowerCase()));
  const ownNames = [...typeNames.values()].filter((n) => !isShop.has(n.trim().toLowerCase()));
  const shopNames = [...shopList, ...ownNames];
  const ownByName = new Map(ownNames.map((n) => [n.trim().toLowerCase(), n] as const));
  const names = new Map(((pr.data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  let projectExpenses: MonthRaw["projectExpenses"] = [];
  if (names.size) {
    const e = await supabase.from("personal_expenses").select("project_id, merchant, category, expense_date, amount_usd").eq("user_id", userId).gte("expense_date", monthStart).lte("expense_date", end).limit(2000);
    projectExpenses = ((e.data ?? []) as { project_id: string; merchant: string | null; category: string | null; expense_date: string; amount_usd: number | string | null }[])
      .filter((x) => names.has(x.project_id)).map((x) => ({ ...x, project_name: names.get(x.project_id)! }));
  }
  let shopItems: MonthRaw["shopItems"] = [];
  if (shopNames.length && receipts.some((r) => r.area !== "other")) {
    const ids = new Set(receipts.filter((r) => r.area !== "other").map((r) => r.id));
    const it = await supabase.from("grocery_items").select("receipt_id, name, category, line_total").eq("user_id", userId).in("category", shopNames).in("receipt_id", [...ids]).limit(5000);
    const byId = new Map(receipts.map((r) => [r.id, r]));
    shopItems = it.error ? [] : ((it.data ?? []) as { receipt_id: string; name: string; category: string | null; line_total: number | string }[]).map((x) => ({ ...x, type_name: isShop.has((x.category ?? "").trim().toLowerCase()) ? null : ownByName.get((x.category ?? "").trim().toLowerCase()) ?? null, purchase_date: byId.get(x.receipt_id)!.purchase_date, store: byId.get(x.receipt_id)!.store, currency: byId.get(x.receipt_id)!.currency }));
  }
  return {
    receipts, shopItems,
    utilities: ut.error ? [] : ((ut.data ?? []) as MonthRaw["utilities"]),
    spends: sp.error ? [] : ((sp.data ?? []) as unknown as MonthRaw["spends"]),
    fuel: fu.error ? [] : ((fu.data ?? []) as unknown as NonNullable<MonthRaw["fuel"]>),
    projectExpenses,
    savings: inputs.savings ?? [],
    fixed: inputs.fixed ?? [],
    typeMains: typeList.map((t) => ({ name: t.name, main: t.main ?? null })),
  };
}
