import { convert, dominantCurrency, type BudgetCurrency } from "@/lib/personal/money";

/** Quick spend: purchases with no receipt. Personal only; a business expense still needs a receipt or invoice. */

export const QUICK_CATEGORIES = ["Coffee & snacks", "Street food", "Transport", "Personal care", "House", "Other"] as const;
export const QUICK_DEFAULT_CURRENCY = "AWG";

export type SpendRow = { id: string; merchant: string | null; amount: number | string; currency: string; amount_usd?: number | string | null; exchange_rate?: number | string | null; category: string; expense_date: string; project_id?: string | null; receipt_path?: string | null; house_area?: string | null };

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * This month's quick spends as one total (null when there are none). The total is in AWG or USD, whichever you use
 * more, and spends in the other one are converted at the peg, so the figure and the count describe the same spends.
 * `skipped` counts any that could not be converted (another currency without a USD amount).
 */
export function summarizeSpends(rows: { amount: number | string; currency: string; amount_usd?: number | string | null }[] | null | undefined, show?: BudgetCurrency): { total: number; currency: string; count: number; skipped: number } | null {
  if (!rows?.length) return null;
  const currency: BudgetCurrency = show ?? dominantCurrency(rows);
  let total = 0, skipped = 0;
  for (const r of rows) {
    const v = convert(num(r.amount), r.currency, currency, r.amount_usd == null ? null : num(r.amount_usd));
    if (v == null) skipped++; else total += v;
  }
  return { total: r2(total), currency, count: rows.length, skipped };
}

/**
 * The category buttons on Quick spend: the admin's enabled list in its order, with House and Other always present (House opens the
 * house fields; Other is the catch-all), and the category of a spend being changed kept so it is never lost.
 * With no list (the migration has not been run) it is the built-in six.
 */
export function quickCategoryList(admin: string[] | null | undefined, current?: string | null): string[] {
  const out = (admin && admin.length ? [...admin] : [...QUICK_CATEGORIES]).map((c) => c.trim()).filter(Boolean);
  const seen = new Set<string>();
  const list = out.filter((c) => (seen.has(c.toLowerCase()) ? false : (seen.add(c.toLowerCase()), true)));
  if (!list.includes(HOUSE_CATEGORY)) list.push(HOUSE_CATEGORY);
  if (!list.some((c) => c === "Other")) list.push("Other");
  if (current && !list.includes(current)) list.push(current);
  return list;
}

export type SpendGroup<T> = { category: string; total: number; count: number; /** share of the month, 0 to 100 */ share: number; rows: T[] };

/**
 * The month's quick spends grouped by category, biggest first, all in the currency of the month total so the shares add up.
 * Ties keep the order of the category list. A spend with no category counts as "Other".
 */
export function groupByCategory<T extends { amount: number | string; currency: string; amount_usd?: number | string | null; category: string }>(rows: T[] | null | undefined, show?: BudgetCurrency): SpendGroup<T>[] {
  if (!rows?.length) return [];
  const currency: BudgetCurrency = show ?? dominantCurrency(rows);
  const by = new Map<string, T[]>();
  for (const r of rows) { const k = r.category?.trim() || "Other"; by.set(k, [...(by.get(k) ?? []), r]); }
  const groups = [...by.entries()].map(([category, list]) => { const t = summarizeSpends(list, currency); return { category, total: t?.total ?? 0, count: list.length, rows: list }; });
  const sum = groups.reduce((t, g) => t + g.total, 0);
  return groups
    .map((g) => ({ ...g, share: sum > 0 ? Math.round((g.total / sum) * 100) : 0 }))
    .sort((a, b) => b.total - a.total || QUICK_CATEGORIES.indexOf(a.category as never) - QUICK_CATEGORIES.indexOf(b.category as never));
}

/** The names you use most, newest-first on ties, with the category and currency you used last, for one-tap chips. */
export function recentNames(rows: SpendRow[], limit = 4): { name: string; category: string; amount: number; currency: string }[] {
  const by = new Map<string, { name: string; count: number; last: SpendRow }>();
  for (const r of rows) {
    const name = (r.merchant ?? "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const cur = by.get(key);
    if (!cur) by.set(key, { name, count: 1, last: r });
    else { cur.count++; if (r.expense_date > cur.last.expense_date) cur.last = r; }
  }
  return [...by.values()]
    .sort((a, b) => b.count - a.count || b.last.expense_date.localeCompare(a.last.expense_date))
    .slice(0, limit)
    .map((x) => ({ name: x.name, category: x.last.category, amount: num(x.last.amount), currency: x.last.currency }));
}

/** "4.5", "4,50" -> 4.5; empty or negative -> null. */
export function parseAmount(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? r2(n) : null;
}

export const HOUSE_CATEGORY = "House";

/** Spends categorised House, or attached to a project, in a calendar year; newest first. */
export function houseSpends(rows: SpendRow[], year: string): SpendRow[] {
  return rows.filter((r) => r.expense_date.startsWith(year) && (r.category === HOUSE_CATEGORY || !!r.project_id || !!r.house_area)).sort((a, b) => b.expense_date.localeCompare(a.expense_date));
}

/** True for a spend that belongs to the house: the House category, a project or an area of the house. */
export const isHouseRow = (r: { category: string; project_id?: string | null; house_area?: string | null }) => r.category === HOUSE_CATEGORY || !!r.project_id || !!r.house_area;

/** The everyday spends only. House costs are counted once, under House & repairs, so they are left out of Quick spend totals. */
export function quickSpends<T extends { category: string; project_id?: string | null; house_area?: string | null }>(rows: T[] | null | undefined): T[] {
  return (rows ?? []).filter((r) => !isHouseRow(r));
}

/** The year's House total in USD, which is comparable across currencies. */
export function houseTotalUsd(rows: SpendRow[]): number {
  return r2(rows.reduce((s, r) => s + num(r.amount_usd), 0));
}

/** The value of an area in a filter or in the dropdown: "area:Bathroom". A project is just its id. */
export const AREA_PREFIX = "area:";

/** Filter by a project id, "area:<name>", "none" (no project and no area) or "all". */
export function filterHouse(rows: SpendRow[], by: string): SpendRow[] {
  if (by === "all") return rows;
  if (by === "none") return rows.filter((r) => !r.project_id && !r.house_area);
  if (by.startsWith(AREA_PREFIX)) return rows.filter((r) => r.house_area === by.slice(AREA_PREFIX.length));
  return rows.filter((r) => r.project_id === by);
}

/** What the House dropdown chose, as the columns to save. A project wins over an area; neither adds nothing. */
export function houseTarget(value: string): { project_id?: string; house_area?: string } {
  if (value.startsWith(AREA_PREFIX)) return { house_area: value.slice(AREA_PREFIX.length) };
  return value ? { project_id: value } : {};
}

/** The categories you use most (last 60 days of spends), most used first, newest first on ties: the one-tap buttons. */
export function topCategories(rows: SpendRow[], limit = 6): string[] {
  const by = new Map<string, { name: string; count: number; last: string }>();
  for (const r of rows) {
    const name = (r.category ?? "").trim();
    if (!name) continue;
    const cur = by.get(name.toLowerCase());
    if (!cur) by.set(name.toLowerCase(), { name, count: 1, last: r.expense_date });
    else { cur.count++; if (r.expense_date > cur.last) cur.last = r.expense_date; }
  }
  return [...by.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)).slice(0, limit).map((x) => x.name);
}
