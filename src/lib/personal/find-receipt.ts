/** Find a receipt: one search over every kind of personal receipt, and the page each result opens. Pure, so it is unit-tested. */
export type FoundReceipt = { key: string; title: string; date: string; amount: number; currency: string; where: string; href: string };

type Grocery = { id: string; store: string | null; purchase_date: string; total: number | string; currency: string; area?: string | null; type_id?: string | null };
type Expense = { id: string; project_id: string; merchant: string | null; amount: number | string; currency: string; category?: string | null; expense_date: string };
type Spend = { id: string; merchant: string | null; amount: number | string; currency: string; category?: string | null; expense_date: string; project_id?: string | null; notes?: string | null };

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** Characters that would change what a Postgres ilike or an or() filter means. */
export const cleanTerm = (s: string) => s.replace(/[%_,()\\*]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

export function groceryHit(r: Grocery, typeNames: Record<string, string>): FoundReceipt {
  const area = r.area === "shopping" ? "shopping" : r.area === "other" && r.type_id ? "other" : "groceries";
  const href = area === "shopping" ? `/personal/shopping/${r.id}` : area === "other" ? `/personal/types/${r.type_id}/${r.id}` : `/personal/groceries/${r.id}`;
  const where = area === "shopping" ? "Shopping" : area === "other" ? typeNames[r.type_id as string] ?? "Receipt type" : "Groceries";
  return { key: `g:${r.id}`, title: r.store?.trim() || "Receipt", date: r.purchase_date, amount: num(r.total), currency: r.currency, where, href };
}

export function expenseHit(r: Expense, project: { name: string; kind: string } | undefined): FoundReceipt {
  const trip = project?.kind === "personal_trip";
  return { key: `e:${r.id}`, title: r.merchant?.trim() || r.category || "Expense", date: r.expense_date, amount: num(r.amount), currency: r.currency, where: project ? `${trip ? "Trip" : "Project"}: ${project.name}` : "Project", href: `/personal/${trip ? "travel" : "projects"}/${r.project_id}` };
}

export function spendHit(r: Spend, project: { name: string; kind: string } | undefined): FoundReceipt {
  const trip = project?.kind === "personal_trip";
  return { key: `s:${r.id}`, title: r.merchant?.trim() || r.notes?.trim() || r.category || "Quick spend", date: r.expense_date, amount: num(r.amount), currency: r.currency, where: project ? `${trip ? "Trip" : "Project"}: ${project.name}` : "Quick spend", href: r.project_id ? `/personal/${trip ? "travel" : "projects"}/${r.project_id}` : "/personal/spend" };
}

/** Newest first; the same receipt found by its store and by an item is listed once. */
export function mergeHits(lists: FoundReceipt[][]): FoundReceipt[] {
  const seen = new Set<string>();
  return lists.flat().filter((h) => (seen.has(h.key) ? false : (seen.add(h.key), true))).sort((a, b) => b.date.localeCompare(a.date));
}
