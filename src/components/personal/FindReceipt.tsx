"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, ListChecks, Search } from "lucide-react";
import { SetupCard } from "@/components/ui/setup-card";
import { PageShell } from "@/components/layout/PageShell";
import { BackLink } from "@/components/ui/page-header";
import { PageTitle } from "@/components/layout/PageTitle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency } from "@/lib/utils";
import { Select } from "@/components/ui/select";
import { todayISO } from "@/lib/utils";
import { businessHit, cleanTerm, dayRange, documentHit, expenseHit, groceryHit, mergeHits, moveFields, spendHit, type FoundReceipt } from "@/lib/personal/find-receipt";

/** Find a receipt: type a store, a shop or an item (pool, Wendy's) and see it wherever it was saved: Groceries, Shopping, your types, projects, trips and quick spends. */
export function FindReceipt() {
  const [q, setQ] = useState("");
  const [day, setDay] = useState(todayISO());
  const [added, setAdded] = useState<FoundReceipt[] | null>(null);
  const [types, setTypes] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hits, setHits] = useState<FoundReceipt[] | null>(null);

  const loadDay = useCallback(async (d: string) => {
    const sb = createClient();
    const { from, to } = dayRange(d);
    const cols = "id, store, purchase_date, total, currency, area, type_id";
    const [g, e, sp, ty, pr, be, tr, dc] = await Promise.all([
      sb.from("grocery_receipts").select(cols).gte("created_at", from).lt("created_at", to).limit(100),
      sb.from("personal_expenses").select("id, project_id, merchant, amount, currency, category, expense_date").gte("created_at", from).lt("created_at", to).limit(100),
      sb.from("personal_spends").select("id, merchant, amount, currency, category, expense_date, project_id, notes").gte("created_at", from).lt("created_at", to).limit(100),
      sb.from("receipt_types").select("id, name").limit(100),
      sb.from("personal_projects").select("id, name, kind").limit(500),
      sb.from("expenses").select("id, trip_id, merchant, amount, currency, category, expense_date").gte("created_at", from).lt("created_at", to).limit(100),
      sb.from("trips").select("id, name").limit(500),
      sb.from("travel_documents").select("id, title, kind, created_at").gte("created_at", from).lt("created_at", to).limit(100),
    ]);
    if (g.error || e.error) { setAdded([]); setError("Could not load that day. Check your connection and try again."); return; }
    const tl = (ty.data ?? []) as { id: string; name: string }[];
    setTypes(tl);
    const names = Object.fromEntries(tl.map((t) => [t.id, t.name]));
    const proj = new Map(((pr.data ?? []) as { id: string; name: string; kind: string }[]).map((p) => [p.id, p]));
    const trips = new Map(((tr.data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t]));
    setAdded(mergeHits([
      ((be.data ?? []) as never[]).map((r: { trip_id: string }) => businessHit(r as never, trips.get(r.trip_id))),
      ((dc.data ?? []) as never[]).map((r) => documentHit(r)),
      ((g.data ?? []) as never[]).map((r) => groceryHit(r, names)),
      ((e.data ?? []) as never[]).map((r: { project_id: string }) => expenseHit(r as never, proj.get(r.project_id))),
      ((sp.data ?? []) as never[]).map((r: { project_id?: string | null }) => spendHit(r as never, r.project_id ? proj.get(r.project_id) : undefined)),
    ]));
  }, []);
  useEffect(() => { setError(null); void loadDay(day); }, [day, loadDay]);

  async function moveTo(h: FoundReceipt, value: string) {
    if (!h.move) return;
    setError(null);
    const { error: err } = await createClient().from("grocery_receipts").update(moveFields(value)).eq("id", h.move.id);
    if (err) return setError("Could not move it. Try again.");
    await loadDay(day);
  }

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const term = cleanTerm(q);
    if (term.length < 2) return setError("Type at least two letters.");
    setBusy(true); setError(null);
    try {
      const sb = createClient();
      const like = `%${term}%`;
      const [byStore, byItem, expenses, spends, types, projects, bizExp, trips, docs] = await Promise.all([
        sb.from("grocery_receipts").select("id, store, purchase_date, total, currency, area, type_id").ilike("store", like).order("purchase_date", { ascending: false }).limit(50),
        sb.from("grocery_items").select("receipt_id").ilike("name", like).limit(200),
        sb.from("personal_expenses").select("id, project_id, merchant, amount, currency, category, expense_date").or(`merchant.ilike.${like},notes.ilike.${like},category.ilike.${like}`).order("expense_date", { ascending: false }).limit(50),
        sb.from("personal_spends").select("id, merchant, amount, currency, category, expense_date, project_id, notes").or(`merchant.ilike.${like},notes.ilike.${like},category.ilike.${like}`).order("expense_date", { ascending: false }).limit(50),
        sb.from("receipt_types").select("id, name").limit(100),
        sb.from("personal_projects").select("id, name, kind").limit(500),
        sb.from("expenses").select("id, trip_id, merchant, amount, currency, category, expense_date").or(`merchant.ilike.${like},notes.ilike.${like},category.ilike.${like}`).order("expense_date", { ascending: false }).limit(50),
        sb.from("trips").select("id, name").limit(500),
        sb.from("travel_documents").select("id, title, kind, created_at").or(`title.ilike.${like},kind.ilike.${like}`).limit(50),
      ]);
      if (byStore.error || expenses.error) throw new Error("search");
      const ids = [...new Set(((byItem.data ?? []) as { receipt_id: string }[]).map((r) => r.receipt_id))].slice(0, 100);
      const viaItems = ids.length ? await sb.from("grocery_receipts").select("id, store, purchase_date, total, currency, area, type_id").in("id", ids).limit(100) : { data: [] as never[] };
      const typeNames = Object.fromEntries(((types.data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]));
      const proj = new Map(((projects.data ?? []) as { id: string; name: string; kind: string }[]).map((p) => [p.id, p]));
      const tripMap = new Map(((trips.data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t]));
      setHits(mergeHits([
        ((bizExp.data ?? []) as never[]).map((r: { trip_id: string }) => businessHit(r as never, tripMap.get(r.trip_id))),
        ((docs.data ?? []) as never[]).map((r) => documentHit(r)),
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
      <BackLink href="/personal" className="-mb-2">Personal</BackLink>
      <PageTitle title="All receipts" sub="See what you added on any day, move it to the right place, or search by store or item. Covers personal receipts, business trip expenses and documents." icon={Search} tone="documents" />
      <SetupCard icon={Search} title="Search" help="By store or item" bodyClassName="p-4">
      <form onSubmit={search} className="flex gap-2" role="search">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pool, Wendy's, pharmacy…" aria-label="Store or item" autoComplete="off" className="h-12" data-testid="find-input" />
        <Button type="submit" className="h-12 px-5" disabled={busy} data-testid="find-go"><Search className="mr-2 h-4 w-4" aria-hidden="true" />{busy ? "Searching…" : "Search"}</Button>
      </form>
      </SetupCard>
      <SetupCard icon={CalendarDays} title="Added on" help="What you added on one day" bodyClassName="space-y-3 p-4" data-testid="find-day">
        <Input type="date" value={day} max={todayISO()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" className="h-12 w-full" data-testid="find-day-input" />
        {added && added.length === 0 && <p className="text-sm text-muted-foreground" data-testid="find-day-empty">Nothing was added on this day.</p>}
        {added && added.length > 0 && (
          <ul className="divide-y" data-testid="find-day-list">
            {added.map((h) => (
              <li key={h.key} className="space-y-2 py-3 first:pt-0 last:pb-0" data-testid="find-day-row">
                <div className="flex items-start justify-between gap-3">
                  <Link href={h.href} className="min-w-0 flex-1"><b className="block break-words text-sm">{h.title}</b><span className="block text-xs text-muted-foreground">{h.date} · {h.where}</span></Link>
                  {h.amount != null && <span className="shrink-0 text-sm font-semibold tabular-nums">{formatCurrency(h.amount, h.currency)}</span>}
                </div>
                <div className="flex items-center gap-3">
                  {h.move && (
                    <Select aria-label={`Move ${h.title} to`} value={h.move.value} onChange={(e) => void moveTo(h, e.target.value)} className="h-10 min-w-0 flex-1 text-sm" data-testid="find-move">
                      <option value="groceries">Groceries</option>
                      <option value="shopping">Shopping</option>
                      {types.map((t) => <option key={t.id} value={`type:${t.id}`}>{t.name}</option>)}
                    </Select>
                  )}
                  <Link href={h.edit} className="ml-auto inline-flex min-h-10 shrink-0 items-center px-2 text-sm font-semibold text-primary">Edit</Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SetupCard>
      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100">{error}</p>}
      {hits && hits.length === 0 && <SetupCard icon={ListChecks} title="Results" bodyClassName="p-4"><p className="text-sm text-muted-foreground" data-testid="find-empty">Nothing found for &ldquo;{cleanTerm(q)}&rdquo;. Try the store name or one word from the receipt. A receipt that was never saved, or saved while offline and not yet synced, will not show here.</p></SetupCard>}
      {hits && hits.length > 0 && (
        <SetupCard icon={ListChecks} title="Results" help={`${hits.length} found`} bodyClassName="px-0 py-0">
        <ul className="divide-y" data-testid="find-results">
          {hits.map((h) => (
            <li key={h.key}>
              <Link href={h.href} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-muted" data-testid="find-row">
                <span className="min-w-0 flex-1"><b className="block truncate text-sm">{h.title}</b><span className="block truncate text-xs text-muted-foreground">{h.date} · {h.where}</span></span>
                {h.amount != null && <span className="text-sm font-semibold tabular-nums">{formatCurrency(h.amount, h.currency)}</span>}
              </Link>
            </li>
          ))}
        </ul>
        </SetupCard>
      )}
    </PageShell>
  );
}
