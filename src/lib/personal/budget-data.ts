import type { SupabaseClient } from "@supabase/supabase-js";
import { BUDGET_COLS, SAVINGS_EVENT_COLS, SAVINGS_PLAN_COLS, SAVINGS_PLAN_COLS_BASE, withColumnFallback, withColumnFallback3 } from "@/lib/columns";
import { onlySpending } from "@/lib/personal/price-notes";
import { monthSavings, readEvent, readPlan } from "@/lib/personal/savings";
import { FIXED_COST_COLS, FIXED_COST_COLS_SHARE, FIXED_ENTRY_COLS } from "@/lib/columns";
import { monthLines, readCost, readEntry, shareLines, type FixedCost } from "@/lib/personal/fixed-costs";
import { fetchShoppingList } from "@/lib/personal/item-rules";
import { spendBelongsToType } from "@/lib/personal/type-quick";
import { readBudget, type BudgetSetting, type MonthInputs } from "@/lib/personal/budget";
import { CALENDAR, periodFor, readPeriodRule, type Period, type PeriodRule } from "@/lib/personal/budget-period";

const monthEnd = (monthStart: string) => {
  const y = Number(monthStart.slice(0, 4)), m = Number(monthStart.slice(5, 7));
  return `${monthStart.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

/** Your saved budgets. `missing` is true when the migration has not been run yet. */
export async function fetchBudgets(supabase: SupabaseClient): Promise<{ rows: BudgetSetting[]; missing: boolean }> {
  const { data, error } = await supabase.from("personal_budgets").select(BUDGET_COLS).limit(100);
  if (error) return { rows: [], missing: /relation|schema cache|does not exist/i.test(error.message ?? "") };
  return { rows: ((data ?? []) as unknown as Parameters<typeof readBudget>[0][]).map(readBudget), missing: false };
}

const NO_TABLE = /relation|schema cache|does not exist/i;

/** How your budget period runs: the calendar month unless you chose your payday (or the migration has not been run). */
export async function fetchPeriodRule(supabase: SupabaseClient, userId?: string): Promise<{ rule: PeriodRule; saved: boolean; missing: boolean }> {
  const q = supabase.from("personal_budget_period").select("mode, start_day, pays_for");
  const { data, error } = await (userId ? q.eq("user_id", userId) : q).limit(1);
  if (error) return { rule: CALENDAR, saved: false, missing: NO_TABLE.test(error.message ?? "") };
  const row = (data ?? [])[0] as Parameters<typeof readPeriodRule>[0];
  return { rule: readPeriodRule(row), saved: !!row, missing: false };
}

/** The period that is running today under your rule. */
export async function fetchCurrentPeriod(supabase: SupabaseClient, today: string, userId?: string): Promise<{ rule: PeriodRule; period: Period }> {
  const { rule } = await fetchPeriodRule(supabase, userId);
  return { rule, period: periodFor(rule, today) };
}

/** Your fixed costs (loans, insurances, credit card, gambling limit). `missing` is true when migration_fixed_costs.sql has not been run. */
export async function fetchFixedCosts(supabase: SupabaseClient): Promise<{ costs: FixedCost[]; missing: boolean }> {
  const first = await supabase.from("fixed_costs").select(FIXED_COST_COLS_SHARE).limit(50);
  // until migration_mortgage_partner.sql is run there is no partner column: read without it
  const { data, error } = first.error && /partner_pct/i.test(first.error.message) ? await supabase.from("fixed_costs").select(FIXED_COST_COLS).limit(50) : first;
  if (error) return { costs: [], missing: /relation|schema cache|does not exist/i.test(error.message ?? "") };
  return { costs: ((data ?? []) as unknown as Record<string, unknown>[]).map(readCost).filter((c): c is FixedCost => !!c), missing: false };
}

/** What you recorded in one month (monthStart is YYYY-MM-01). Any part that cannot be read counts as nothing. */
export async function fetchMonthInputs(supabase: SupabaseClient, monthStart: string, userId?: string, period?: Period): Promise<MonthInputs> {
  // by default the calendar month; with a payday period, everything between its first and last day (fixed costs and savings still belong to the month it is named after)
  const from = period?.start ?? monthStart;
  const end = period?.end ?? monthEnd(monthStart);
  const range = period ? { start: from, end } : undefined;
  const mine = <T,>(q: T): T => (userId ? (q as unknown as { eq: (c: string, v: string) => T }).eq("user_id", userId) : q);
  const [g, u, ud, s, pr, fu] = await Promise.all([
    withColumnFallback3((cols) => mine(supabase.from("grocery_receipts").select(cols).gte("purchase_date", from).lte("purchase_date", end).limit(2000)), "total, currency, prices_only, area, type_id", "total, currency, prices_only, area", "total, currency").then((r) => onlySpending<{ total: number; currency: string }>(r)),
    // utilities count in the month they were PAID; bills not paid yet are only reported as "still due"
    mine(supabase.from("utility_bills").select("amount_usd").gte("paid_on", from).lte("paid_on", end).limit(200)),
    mine(supabase.from("utility_bills").select("amount_usd, due_date").is("paid_on", null).limit(200)),
    withColumnFallback3((cols) => mine(supabase.from("personal_spends").select(cols).gte("expense_date", from).lte("expense_date", end).limit(2000)), "amount, currency, amount_usd, category, project_id, house_area", "amount, currency, amount_usd, category, project_id", "amount, currency, amount_usd, category"),
    mine(supabase.from("personal_projects").select("id").eq("kind", "home_project").limit(500)),
    // fuel fill-ups (nothing when the table is missing)
    mine(supabase.from("fuel_fillups").select("amount, currency, amount_usd").gte("fill_date", from).lte("fill_date", end).limit(500)),
  ]);
  // receipt lines in a shopping category (notebooks, clothes...) count under Shopping, not Groceries;
  // lines in one of your own categories (Pets, Automotive) count in that type
  const shopList = await fetchShoppingList(supabase);
  const ty = await mine(supabase.from("receipt_types").select("id, name").limit(100));
  const myTypes = ty.error ? [] : ((ty.data ?? []) as unknown as { id: string; name: string }[]);
  const isShop = new Set(shopList.map((n) => n.trim().toLowerCase()));
  const ownNames = myTypes.map((t) => t.name).filter((n) => !isShop.has(n.trim().toLowerCase()));
  const shopNames = [...shopList, ...ownNames];
  const sh = await mine(supabase.from("grocery_items").select("category, line_total, grocery_receipts!inner(purchase_date, currency, prices_only, area)").in("category", shopNames).gte("grocery_receipts.purchase_date", from).lte("grocery_receipts.purchase_date", end).limit(2000));
  const shopping = sh.error ? [] : ((sh.data ?? []) as unknown as { category: string | null; line_total: number | string; grocery_receipts: { currency: string; prices_only?: boolean | null; area?: string | null } | { currency: string; prices_only?: boolean | null; area?: string | null }[] }[])
    .map((r) => ({ amount: r.line_total, category: r.category, rc: Array.isArray(r.grocery_receipts) ? r.grocery_receipts[0] : r.grocery_receipts }))
    .filter((r) => r.rc && !r.rc.prices_only && r.rc.area !== "other")
    .map((r) => ({ amount: r.amount, currency: r.rc.currency, type_id: isShop.has((r.category ?? "").trim().toLowerCase()) ? null : myTypes.find((t) => t.name.trim().toLowerCase() === (r.category ?? "").trim().toLowerCase())?.id ?? null }));
  const homeIds = new Set(((pr.data ?? []) as { id: string }[]).map((p) => p.id));
  let projects: MonthInputs["projects"] = [];
  if (homeIds.size) {
    const e = await mine(supabase.from("personal_expenses").select("project_id, amount_usd").gte("expense_date", from).lte("expense_date", end).limit(2000));
    projects = ((e.data ?? []) as { project_id: string; amount_usd: number | string | null }[]).filter((x) => homeIds.has(x.project_id));
  }
  // savings plans: what they put aside this month (nothing when the tables are missing)
  const [pl, ev] = await Promise.all([
    withColumnFallback((cols) => mine(supabase.from("savings_plans").select(cols).limit(100)), SAVINGS_PLAN_COLS, SAVINGS_PLAN_COLS_BASE),
    mine(supabase.from("savings_events").select(SAVINGS_EVENT_COLS).limit(1000)),
  ]);
  const savings = pl.error || ev.error ? [] : monthSavings(((pl.data ?? []) as unknown as Parameters<typeof readPlan>[0][]).map(readPlan), ((ev.data ?? []) as unknown as Parameters<typeof readEvent>[0][]).map(readEvent), monthStart);
  // fixed costs: loans, insurances, credit card and gambling that fall in this month (nothing when the table is missing)
  const [fc0, fe, share] = await Promise.all([
    mine(supabase.from("fixed_costs").select(FIXED_COST_COLS_SHARE).limit(50)),
    mine(supabase.from("fixed_entries").select(FIXED_ENTRY_COLS).gte("on_date", from).lte("on_date", end).limit(2000)),
    // what a partner's mortgage share adds to your month (nothing when it is not set up)
    userId ? supabase.rpc("household_mortgage_share_for", { p_user: userId, p_month: monthStart }) : supabase.rpc("household_mortgage_share", { p_month: monthStart }),
  ]);
  const fc = fc0.error && /partner_pct/i.test(fc0.error.message) ? await mine(supabase.from("fixed_costs").select(FIXED_COST_COLS).limit(50)) : fc0;
  const costs = fc.error ? [] : ((fc.data ?? []) as unknown as Record<string, unknown>[]).map(readCost).filter((c): c is FixedCost => !!c);
  const entries = fe.error ? [] : ((fe.data ?? []) as unknown as Record<string, unknown>[]).map(readEntry).filter((e): e is NonNullable<ReturnType<typeof readEntry>> => !!e);
  // a household that shares the cost: your share of its receipts instead of what you paid (nothing when it is off or not set up)
  const split = period
    ? (userId ? await supabase.rpc("household_split_adjust_for_range", { p_user: userId, p_from: from, p_to: end }) : await supabase.rpc("household_split_adjust_range", { p_from: from, p_to: end }))
    : (userId ? await supabase.rpc("household_split_adjust_for", { p_user: userId, p_month: monthStart }) : await supabase.rpc("household_split_adjust", { p_month: monthStart }));
  const splitRows = split.error || !Array.isArray(split.data) ? [] : (split.data as { currency: string; amount: number | string }[]).filter((x) => Number.isFinite(Number(x.amount)) && Number(x.amount) !== 0).map((x) => ({ total: Number(x.amount), currency: x.currency }));
  return {
    fixed: [...monthLines(costs, entries, monthStart, range), ...(share.error ? [] : shareLines(share.data))],
    shopping,
    savings,
    groceries: [...(g.error ? [] : (g.data ?? [])), ...splitRows],
    utilities: u.error ? [] : ((u.data ?? []) as MonthInputs["utilities"]),
    utilitiesDue: ud.error ? [] : ((ud.data ?? []) as MonthInputs["utilities"]),
    spends: s.error ? [] : ((s.data ?? []) as unknown as MonthInputs["spends"]).map((x) => { const t = myTypes.find((y) => spendBelongsToType(x.category, y.name)); return t ? { ...x, type_id: t.id } : x; }),
    fuel: fu.error ? [] : ((fu.data ?? []) as unknown as NonNullable<MonthInputs["fuel"]>),
    projects,
  };
}
