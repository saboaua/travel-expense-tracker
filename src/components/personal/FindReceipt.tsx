"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";
import { PageShell } from "@/components/layout/PageShell";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency } from "@/lib/utils";
import { cleanTerm, expenseHit, groceryHit, mergeHits, spendHit, type FoundReceipt } from "@/lib/personal/find-receipt";

/** Find a receipt: type a store, a shop or an item (pool, Wendy's) and see it wherever it was saved: Groceries, Shopping, your types, projects, trips and quick spends. */
export function FindReceipt() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hits, setHits] = useState<FoundReceipt[] | null>(null);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const term = cleanTerm(q);
    if (term.length < 2) return setError("Type at least two letters.");
    setBusy(true); setError(null);
    try {
      const sb = createClient();
      const like = `%${term}%`;
      const [byStore, byItem, expenses, spends, types, projects] = await Promise.all([
        sb.from("grocery_receipts").select("id, store, purchase_date, total, currency, area, type_id").ilike("store", like).order("purchase_date", { ascending: false }).limit(50),
        sb.from("grocery_items").select("receipt_id").ilike("name", like).limit(200),
        sb.from("personal_expenses").select("id, project_id, merchant, amount, currency, category, expense_date").or(`merchant.ilike.${like},notes.ilike.${like},category.ilike.${like}`).order("expense_date", { ascending: false }).limit(50),
        sb.from("personal_spends").select("id, merchant, amount, currency, category, expense_date, project_id, notes").or(`merchant.ilike.${like},notes.ilike.${like},category.ilike.${like}`).order("expense_date", { ascending: false }).limit(50),
        sb.from("receipt_types").select("id, name").limit(100),
        sb.from("personal_projects").select("id, name, kind").limit(500),
      ]);
      if (byStore.error || expenses.error) throw new Error("search");
      const ids = [...new Set(((byItem.data ?? []) as { receipt_id: string }[]).map((r) => r.receipt_id))].slice(0, 100);
      const viaItems = ids.length ? await sb.from("grocery_receipts").select("id, store, purchase_date, total, currency, area, type_id").in("id", ids).limit(100) : { data: [] as never[] };
      const typeNames = Object.fromEntries(((types.data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]));
      const proj = new Map(((projects.data ?? []) as { id: string; name: string; kind: string }[]).map((p) => [p.id, p]));
      setHits(mergeHits([
        ((byStore.data ?? []) as never[]).map((r) => groceryHit(r, typeNames)),
        ((viaItems.data ?? []) as never[]).map((r) => groceryHit(r, typeNames)),
        ((expenses.data ?? []) as never[]).map((r: { project_id: string }) => expenseHit(r as never, proj.get(r.project_id))),
        ((spends.data ?? []) as never[]).map((r: { project_id?: string | null }) => spendHit(r as never, r.project_id ? proj.get(r.project_id) : undefined)),
      ]));
    } catch {
      setError("Could not search. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell size="form" className="space-y-4">
      <Link href="/personal" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Personal</Link>
      <PageHeader title="Find a receipt" description="Search by store or item. It looks in Groceries, Shopping, your receipt types, projects, trips and quick spends." />
      <form onSubmit={search} className="flex gap-2" role="search">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pool, Wendy's, pharmacy…" aria-label="Store or item" autoComplete="off" className="h-12" data-testid="find-input" />
        <Button type="submit" className="h-12 px-5" disabled={busy} data-testid="find-go"><Search className="mr-2 h-4 w-4" aria-hidden="true" />{busy ? "Searching…" : "Search"}</Button>
      </form>
      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100">{error}</p>}
      {hits && hits.length === 0 && <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground" data-testid="find-empty">Nothing found for &ldquo;{cleanTerm(q)}&rdquo;. Try the store name or one word from the receipt. A receipt that was never saved, or saved while offline and not yet synced, will not show here.</p>}
      {hits && hits.length > 0 && (
        <ul className="divide-y rounded-2xl border bg-card" data-testid="find-results">
          {hits.map((h) => (
            <li key={h.key}>
              <Link href={h.href} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-muted" data-testid="find-row">
                <span className="min-w-0 flex-1"><b className="block truncate text-sm">{h.title}</b><span className="block truncate text-xs text-muted-foreground">{h.date} · {h.where}</span></span>
                <span className="text-sm font-semibold tabular-nums">{formatCurrency(h.amount, h.currency)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
