/** Quick spends that belong on a receipt type's page: the same category name, or any eating-out name on a Food type. */
import { FOOD_TYPE, isFoodName, norm } from "@/lib/receipt-types";
import { convert, round2, type BudgetCurrency } from "@/lib/personal/money";

export type TypeSpend = { id: string; merchant: string | null; amount: number | string; currency: string; amount_usd?: number | string | null; category: string; expense_date: string };

const FOOD_TYPE_NAMES = ["food dining", "food", "dining", "eating out", "restaurants", "restaurant", "fast food"];

export function spendBelongsToType(category: string, typeName: string): boolean {
  if (norm(category) === norm(typeName)) return true;
  return FOOD_TYPE_NAMES.includes(norm(typeName)) && (isFoodName(category) || norm(category) === norm(FOOD_TYPE));
}

/** This month's quick spends for the type, newest first, and their total in `currency` (spends that cannot be converted are counted apart). */
export function typeQuickSpends(spends: TypeSpend[], typeName: string, month: string, currency: BudgetCurrency) {
  const rows = spends.filter((s) => s.expense_date.slice(0, 7) === month && spendBelongsToType(s.category, typeName)).sort((a, b) => (a.expense_date < b.expense_date ? 1 : -1));
  let total = 0, skipped = 0;
  for (const s of rows) {
    const v = convert(Number(s.amount), s.currency, currency, s.amount_usd == null ? null : Number(s.amount_usd));
    if (v == null) skipped++; else total += v;
  }
  return { rows, total: round2(total), skipped };
}
