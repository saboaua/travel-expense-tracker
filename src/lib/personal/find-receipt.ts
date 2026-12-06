/** Find a receipt: one search over every kind of personal receipt, and the page each result opens. Pure, so it is unit-tested. */
export type FoundReceipt = { key: string; title: string; date: string; amount: number | null; currency: string; where: string; href: string; /** Where its edit form is */ edit: string; /** A grocery-style receipt can be moved between Groceries, Shopping and your types */ move?: { id: string; value: string } };

type Grocery = { id: string; store: string | null; purchase_date: string; total: number | string; currency: string; area?: string | null; type_id?: string | null };
type Expense = { id: string; project_id: string; merchant: string | null; amount: number | string; currency: string; category?: string | null; expense_date: string };
type Spend = { id: string; merchant: string | null; amount: number | string; currency: string; category?: string | null; expense_date: string; project_id?: string | null; notes?: string | null };

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

type BizExpense = { id: string; trip_id: string; merchant: string | null; amount: number | string; currency: string | null; category?: string | null; expense_date: string };
type Doc = { id: string; title: string | null; kind?: string | null; created_at?: string | null };

/** A business expense (a trip's receipt), so a receipt scanned on the Business side is found too. */
export function businessHit(r: BizExpense, trip: { name: string } | undefined): FoundReceipt {
  return { key: `b:${r.id}`, title: r.merchant?.trim() || r.category || "Expense", date: r.expense_date, amount: num(r.amount), currency: r.currency || "USD", where: `Business trip${trip ? `: ${trip.name}` : ""}`, href: `/trips/${r.trip_id}`, edit: `/trips/${r.trip_id}/expenses/${r.id}` };
}

/** A document uploaded with the dashboard Upload button. It has no amount. */
export function documentHit(r: Doc): FoundReceipt {
  return { key: `d:${r.id}`, title: r.title?.trim() || r.kind || "Document", date: (r.created_at ?? "").slice(0, 10), amount: null, currency: "", where: "Documents", href: "/documents", edit: "/documents" };
}

/** Characters that would change what a Postgres ilike or an or() filter means. */
export const cleanTerm = (s: string) => s.replace(/[%_,()\\*]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

export function groceryHit(r: Grocery, typeNames: Record<string, string>): FoundReceipt {
  const area = r.area === "shopping" ? "shopping" : r.area === "other" && r.type_id ? "other" : "groceries";
  const href = area === "shopping" ? `/personal/shopping/${r.id}` : area === "other" ? `/personal/types/${r.type_id}/${r.id}` : `/personal/groceries/${r.id}`;
  const where = area === "shopping" ? "Shopping" : area === "other" ? typeNames[r.type_id as string] ?? "Receipt type" : "Groceries";
  return { key: `g:${r.id}`, title: r.store?.trim() || "Receipt", date: r.purchase_date, amount: num(r.total), currency: r.currency, where, href, edit: `${href}/edit`, move: { id: r.id, value: area === "other" ? `type:${r.type_id}` : area } };
}

export function expenseHit(r: Expense, project: { name: string; kind: string } | undefined): FoundReceipt {
  const trip = project?.kind === "personal_trip";
  return { key: `e:${r.id}`, title: r.merchant?.trim() || r.category || "Expense", date: r.expense_date, amount: num(r.amount), currency: r.currency, where: project ? `${trip ? "Trip" : "Project"}: ${project.name}` : "Project", href: `/personal/${trip ? "travel" : "projects"}/${r.project_id}`, edit: `/personal/${trip ? "travel" : "projects"}/${r.project_id}/expense/${r.id}` };
}

export function spendHit(r: Spend, project: { name: string; kind: string } | undefined): FoundReceipt {
  const trip = project?.kind === "personal_trip";
  return { key: `s:${r.id}`, title: r.merchant?.trim() || r.notes?.trim() || r.category || "Quick spend", date: r.expense_date, amount: num(r.amount), currency: r.currency, where: project ? `${trip ? "Trip" : "Project"}: ${project.name}` : "Quick spend", href: r.project_id ? `/personal/${trip ? "travel" : "projects"}/${r.project_id}` : "/personal/spend", edit: "/personal/spend" };
}

/** Newest first; the same receipt found by its store and by an item is listed once. */
export function mergeHits(lists: FoundReceipt[][]): FoundReceipt[] {
  const seen = new Set<string>();
  return lists.flat().filter((h) => (seen.has(h.key) ? false : (seen.add(h.key), true))).sort((a, b) => b.date.localeCompare(a.date));
}

/** The start and end of a calendar day on this device, as timestamps for a created_at filter. */
export function dayRange(day: string): { from: string; to: string } {
  const from = new Date(`${day}T00:00:00`);
  const to = new Date(from); to.setDate(to.getDate() + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

/** What a Move to choice changes on a grocery receipt: its area and type. */
export function moveFields(value: string): { area: "groceries" | "shopping" | "other"; type_id: string | null } {
  if (value.startsWith("type:")) return { area: "other", type_id: value.slice(5) };
  return { area: value === "shopping" ? "shopping" : "groceries", type_id: null };
}
