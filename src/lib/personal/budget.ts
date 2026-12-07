/**
 * The monthly budget on Personal. Pure functions, so they can be tested without a database.
 *
 * One budget applies to every month; a budget saved for a single month wins over it for that month. What you spent is
 * added up from groceries, utilities, quick spends and house costs, in the budget's currency (AWG or USD, pegged at 1.79).
 */
import { convert, round2, type BudgetCurrency } from "@/lib/personal/money";
import { HOUSE_CATEGORY } from "@/lib/personal/quick-spend";
import { totalsByCategory, type FixedCategory, type FixedLine } from "@/lib/personal/fixed-costs";
import { daysBetween, shiftMonth, type Period } from "@/lib/personal/budget-period";

export const BUDGET_AREAS = [
  { key: "groceries", label: "Groceries" },
  { key: "utilities", label: "Utilities" },
  { key: "quick", label: "Quick spend" },
  { key: "fuel", label: "Fuel" },
  { key: "house", label: "House" },
] as const;
export type BudgetArea = (typeof BUDGET_AREAS)[number]["key"];
/** Savings is counted in the budget too, but it has no limit of its own: the plan itself is the limit. */
export type SpentArea = BudgetArea | "savings" | "shopping";
/** What each area added. The fixed-cost areas (loans, insurances, credit card, gambling) are optional so older callers keep working. */
export type ByArea = Record<SpentArea, number> & Partial<Record<FixedCategory, number>>;
export const FIXED_AREAS: FixedCategory[] = ["loans", "insurances", "cards", "gambling"];
export type { BudgetCurrency };
export { convert, round2 };
export type Limits = Partial<Record<BudgetArea, number>>;

export type BudgetSetting = { id?: string; month: string | null; amount: number; currency: BudgetCurrency; limits: Limits; alert_at_80: boolean };
export type BudgetState = "ok" | "near" | "over";

/** Near is 80% of the budget or more. */
export const NEAR_AT = 0.8;

/** The budget that counts for a month (YYYY-MM-01): its own one, else the "every month" one, else none. */
export function pickBudget(rows: BudgetSetting[] | null | undefined, month: string): BudgetSetting | null {
  const list = rows ?? [];
  return list.find((r) => r.month === month) ?? list.find((r) => !r.month) ?? null;
}

export function cleanLimits(raw: unknown): Limits {
  const out: Limits = {};
  if (!raw || typeof raw !== "object") return out;
  for (const a of BUDGET_AREAS) {
    const n = Number((raw as Record<string, unknown>)[a.key]);
    if (Number.isFinite(n) && n > 0) out[a.key] = round2(n);
  }
  return out;
}

export function readBudget(r: { id?: string; month?: string | null; amount: number | string; currency: string; limits?: unknown; alert_at_80?: boolean | null }): BudgetSetting {
  return { id: r.id, month: r.month ?? null, amount: Number(r.amount), currency: r.currency === "USD" ? "USD" : "AWG", limits: cleanLimits(r.limits), alert_at_80: !!r.alert_at_80 };
}

export type MonthInputs = {
  groceries: { total: number | string; currency: string; area?: string | null; type_id?: string | null }[];
  /** utility bills PAID in the month */
  utilities: { amount_usd: number | string | null }[];
  /** utility bills not paid yet: not counted, only mentioned (optional) */
  utilitiesDue?: { amount_usd: number | string | null; due_date?: string | null }[];
  spends: { amount: number | string; currency: string; amount_usd?: number | string | null; category: string; project_id?: string | null; house_area?: string | null; /** the receipt type it is filed under (Food...): counted there, not in Quick spend */ type_id?: string | null }[];
  /** fill-ups of the car this month (optional: older callers have none) */
  fuel?: { amount: number | string; currency: string; amount_usd?: number | string | null }[];
  /** costs of your projects this month */
  projects: { amount_usd: number | string | null }[];
  /** what your savings plans put aside this month (optional: older callers have none) */
  savings?: { amount: number; currency: string }[];
  /** receipt lines in a shopping category (notebooks, clothes...): counted under Shopping and taken out of Groceries (optional) */
  shopping?: { amount: number | string; currency: string; /** a line in one of your own categories (Pets, Automotive): it counts in that type, not in Shopping */ type_id?: string | null }[];
  /** fixed costs that fall in this month: loans, insurances, credit card, gambling (optional) */
  fixed?: FixedLine[];
};

/** A quick spend that belongs to the house: the House category, a project or an area of the house. */
export const isHouseSpend = (s: { category: string; project_id?: string | null; house_area?: string | null }) => s.category === HOUSE_CATEGORY || !!s.project_id || !!s.house_area;

/** What each area added this month, in the budget's currency. Amounts that cannot be converted are left out. */
export function spentByArea(inp: MonthInputs, currency: BudgetCurrency): ByArea {
  const out: ByArea = { groceries: 0, utilities: 0, quick: 0, fuel: 0, house: 0, savings: 0, shopping: 0 };
  const add = (k: SpentArea, v: number | null) => { if (v != null && Number.isFinite(v)) out[k] += v; };
  for (const g of inp.groceries) if (!(g.area === "other" && g.type_id)) add("groceries", convert(Number(g.total), g.currency, currency));
  for (const x of inp.shopping ?? []) { const v = convert(Number(x.amount), x.currency, currency); if (!x.type_id) add("shopping", v); add("groceries", v == null ? null : -v); }
  for (const u of inp.utilities) add("utilities", convert(Number(u.amount_usd) || 0, "USD", currency));
  for (const s of inp.spends) if (isHouseSpend(s) || !s.type_id) add(isHouseSpend(s) ? "house" : "quick", convert(Number(s.amount), s.currency, currency, s.amount_usd == null ? null : Number(s.amount_usd)));
  for (const f of inp.fuel ?? []) add("fuel", convert(Number(f.amount), f.currency, currency, f.amount_usd == null ? null : Number(f.amount_usd)));
  for (const p of inp.projects) add("house", convert(Number(p.amount_usd) || 0, "USD", currency));
  for (const x of inp.savings ?? []) add("savings", convert(Number(x.amount), x.currency, currency));
  const fx = totalsByCategory(inp.fixed ?? [], currency);
  if (inp.fixed) for (const k of FIXED_AREAS) out[k] = fx[k];
  for (const k of Object.keys(out) as (SpentArea | FixedCategory)[]) out[k] = round2(out[k] ?? 0);
  return out;
}

/** What your own receipt types added this month (by type id), in the budget's currency. Receipts of a type that was deleted count as Groceries. */
export function spentByTypeId(inp: MonthInputs, currency: BudgetCurrency): Record<string, number> {
  const out: Record<string, number> = {};
  for (const g of inp.groceries) {
    if (g.area !== "other" || !g.type_id) continue;
    const v = convert(Number(g.total), g.currency, currency);
    if (v != null && Number.isFinite(v)) out[g.type_id] = round2((out[g.type_id] ?? 0) + v);
  }
  // receipt lines in one of your own categories (pet food on a supermarket receipt) count in that type and come out of Groceries
  for (const x of inp.shopping ?? []) {
    if (!x.type_id) continue;
    const v = convert(Number(x.amount), x.currency, currency);
    if (v != null && Number.isFinite(v)) out[x.type_id] = round2((out[x.type_id] ?? 0) + v);
  }
  // a quick spend tagged with a type's name (a food truck under Food) counts in that type, once, and not in Quick spend
  for (const s of inp.spends) {
    if (!s.type_id || isHouseSpend(s)) continue;
    const v = convert(Number(s.amount), s.currency, currency, s.amount_usd == null ? null : Number(s.amount_usd));
    if (v != null && Number.isFinite(v)) out[s.type_id] = round2((out[s.type_id] ?? 0) + v);
  }
  return out;
}

/** Utility bills still unpaid, in the budget's currency: not part of what you spent until you pay them. */
export function utilitiesDueAmount(inp: MonthInputs, currency: BudgetCurrency): number {
  return round2((inp.utilitiesDue ?? []).reduce((t, u) => t + (convert(Number(u.amount_usd) || 0, "USD", currency) ?? 0), 0));
}

/**
 * When the "every month" budget is changed, the months before the current one must keep the old numbers. Their own rows are saved
 * from the month the old budget was created up to (not including) the current month, skipping months that already have one.
 * Without a creation date it is just the month before. At most 24 months.
 */
export function monthsToFreeze(createdAt: string | null | undefined, currentMonth: string, rows: BudgetSetting[]): string[] {
  const first = /^\d{4}-\d{2}/.test(createdAt ?? "") ? `${(createdAt as string).slice(0, 7)}-01` : shiftMonth(currentMonth, -1);
  const out: string[] = [];
  for (let m = first < shiftMonth(currentMonth, -24) ? shiftMonth(currentMonth, -24) : first; m < currentMonth; m = shiftMonth(m, 1)) {
    if (!rows.some((r) => r.month === m)) out.push(m);
  }
  return out;
}

/**
 * Unpaid utility bills that are due by the end of the period (or have no date), in the budget's currency. They are not in "spent"
 * until you pay them, so the per-day figure keeps them aside. Fixed costs are not here: they already count in the month they fall due.
 */
export function billsDueBy(inp: MonthInputs, currency: BudgetCurrency, periodEnd: string): number {
  return round2((inp.utilitiesDue ?? []).filter((u) => !u.due_date || u.due_date.slice(0, 10) <= periodEnd).reduce((t, u) => t + (convert(Number(u.amount_usd) || 0, "USD", currency) ?? 0), 0));
}

/** How many entries could not be converted to the budget's currency (a receipt in euros, say) and so are left out. */
export function uncountedEntries(inp: MonthInputs, currency: BudgetCurrency): number {
  let n = 0;
  for (const g of inp.groceries) if (convert(Number(g.total), g.currency, currency) == null) n++;
  for (const s of inp.spends) if (convert(Number(s.amount), s.currency, currency, s.amount_usd == null ? null : Number(s.amount_usd)) == null) n++;
  for (const f of inp.fuel ?? []) if (convert(Number(f.amount), f.currency, currency, f.amount_usd == null ? null : Number(f.amount_usd)) == null) n++;
  return n;
}

/** What the phone alert reacts to: 80% ("near"), all of it used ("full") and past it ("over"). */
export type AlertState = "ok" | "near" | "full" | "over";
export function alertState(spent: number, budget: number): AlertState {
  if (budget <= 0) return "ok";
  if (spent > budget) return "over";
  if (spent >= budget) return "full";
  return spent >= budget * NEAR_AT ? "near" : "ok";
}

export function budgetState(spent: number, budget: number): BudgetState {
  if (budget <= 0) return "ok";
  if (spent > budget) return "over";
  return spent >= budget * NEAR_AT ? "near" : "ok";
}

export type BudgetView = {
  budget: number; currency: BudgetCurrency; spent: number; left: number; over: number;
  state: BudgetState; byArea: ByArea; limits: Limits;
  /** days still to go in the period, today included; 0 after the last day */
  daysLeft: number; daysInMonth: number;
  /** how much a day you can still spend; null when nothing is left or the period is over */
  perDay: number | null;
  /** unpaid bills kept aside before working out perDay (0 when none) */
  billsDue: number;
  /** how far through the period we are, 0..1 */
  pace: number;
  /** entries left out because their currency could not be converted */
  uncounted: number;
  /** what each of your receipt types added (by type id); already part of spent */
  byType: Record<string, number>;
};

export function daysInMonthOf(today: string): number {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export type ViewOptions = { period?: Period; billsDue?: number };

export function budgetView(setting: BudgetSetting, byArea: ByArea, today: string, uncounted = 0, byType: Record<string, number> = {}, opts: ViewOptions = {}): BudgetView {
  const spent = round2(BUDGET_AREAS.reduce((t, a) => t + (byArea[a.key] ?? 0), 0) + (byArea.savings ?? 0) + (byArea.shopping ?? 0) + FIXED_AREAS.reduce((t, k) => t + (byArea[k] ?? 0), 0) + Object.values(byType).reduce((t, v) => t + v, 0));
  const p = opts.period;
  const dim = p ? p.days : daysInMonthOf(today);
  // day = which day of the period today is (1 = first day); before the period starts it is 1, after it ends it is past the last
  const day = p ? Math.max(1, daysBetween(p.start, today) + 1) : Number(today.slice(8, 10));
  const daysLeft = Math.max(0, dim - day + 1);
  const left = round2(Math.max(0, setting.amount - spent));
  const billsDue = round2(Math.max(0, opts.billsDue ?? 0));
  const spare = round2(left - billsDue);
  return {
    budget: setting.amount, currency: setting.currency, spent, left, over: round2(Math.max(0, spent - setting.amount)),
    state: budgetState(spent, setting.amount), byArea, limits: setting.limits, daysLeft, daysInMonth: dim,
    perDay: spare > 0 && daysLeft > 0 ? Math.round(spare / daysLeft) : null, billsDue,
    pace: Math.min(1, Math.max(0, (day - 1) / dim)),
    uncounted, byType,
  };
}

/** Parses what is typed into a budget box: a comma or a dot, nothing for "no limit". */
export function parseBudgetInput(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() !== "" && Number.isFinite(n) && n > 0 ? round2(n) : null;
}
