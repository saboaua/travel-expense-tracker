"use client";

import { useMemo, useState } from "react";
import { Check, Lock, ShoppingCart, Trash2, Users } from "lucide-react";
import { SetupCard } from "@/components/ui/setup-card";
import { Tabs } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/use-cached-query";
import { counts, filterItems, keyOf, orderItems, type Item, type ListFilter, type State } from "@/lib/personal/household";
import { withColumnFallback } from "@/lib/columns";

type Row = Item & { product_key: string; qty: number; added_by: string | null };
const FULL = "id, user_id, household_id, product_key, name, qty, done, done_by, done_at, added_by, created_at";
const BASE = "id, user_id, product_key, name, qty, created_at";

/** One shopping list: your own items and the household's together. Shared items show who added them; private ones only you see. */
export function HouseholdList({ state, uid, onChanged }: { state: State; uid: string; onChanged?: () => void }) {
  const hid = state.household?.id ?? null;
  const live = !!state.household?.active;
  const listQ = useCachedQuery<Row[]>((u) => `${u}:household:list`, async (sb) => {
    const r = await withColumnFallback((cols) => sb.from("shopping_list_items").select(cols).order("created_at").limit(500), FULL, BASE);
    const rows = ((r.data ?? []) as unknown as Partial<Row>[]).map((x) => ({ done: false, household_id: null, added_by: null, ...x })) as Row[];
    return { data: rows, error: r.error };
  }, []);
  const rows = useMemo(() => listQ.data ?? [], [listQ.data]);
  const [filter, setFilter] = useState<ListFilter>("all");
  const [name, setName] = useState("");
  const [shared, setShared] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const nameOf = (id: string | null) => (id && id === uid ? "You" : state.members.find((m) => m.user_id === id)?.name ?? "Someone");
  const shown = useMemo(() => orderItems(filterItems(rows, hid ? filter : "all", uid)), [rows, filter, hid, uid]);
  const n = useMemo(() => counts(rows, uid), [rows, uid]);
  const locked = (r: Row) => !!r.household_id && !live;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const label = name.trim();
    if (!label) return setError("Type what to buy, for example milk.");
    setError(null);
    const toHousehold = !!hid && live && shared;
    const { error: err } = await createClient().from("shopping_list_items").upsert(
      { user_id: uid, product_key: keyOf(label), name: label.slice(0, 160), qty: 1, household_id: toHousehold ? hid : null, done: false, done_by: null, done_at: null, added_by: uid },
      { onConflict: "user_id,product_key" },
    );
    if (err) return setError(/relation|schema cache|column/i.test(err.message) ? "Run supabase/migration_household.sql in the Supabase SQL Editor, then reload." : "Could not add it. Try again.");
    setName("");
    await listQ.reload();
    onChanged?.();
    if (toHousehold) { try { await fetch("/api/household/list-added", { method: "POST" }); } catch { /* the message is optional */ } }
  }
  async function tick(r: Row) {
    setError(null);
    const done = !r.done;
    const { error: err } = await createClient().from("shopping_list_items").update({ done, done_by: done ? uid : null, done_at: done ? new Date().toISOString() : null }).eq("id", r.id);
    if (err) return setError("Could not change it. Try again.");
    await listQ.reload();
  }
  async function remove(r: Row) {
    const { error: err } = await createClient().from("shopping_list_items").delete().eq("id", r.id);
    if (err) return setError("Could not remove it. Try again.");
    await listQ.reload();
  }
  async function clearBought() {
    const ids = shown.filter((r) => r.done && !locked(r)).map((r) => r.id);
    if (!ids.length) return;
    const { error: err } = await createClient().from("shopping_list_items").delete().in("id", ids);
    if (err) return setError("Could not clear them. Try again.");
    await listQ.reload();
  }

  return (
    <SetupCard icon={ShoppingCart} title="Shopping list" help={hid ? "Yours and the household's" : "What you need to buy"} bodyClassName="space-y-3 p-4" data-testid="household-list">
      {hid && <Tabs semantics="group" fullWidth label="Show" testIdPrefix="list-filter" value={filter} onChange={(v) => setFilter(v as ListFilter)} options={[{ id: "all", label: "All", count: n.all }, { id: "mine", label: "Mine", count: n.mine }, { id: "shared", label: "Shared", count: n.shared }]} />}
      <form onSubmit={add} className="flex gap-2">
        <Input aria-label="Add an item" placeholder="Add milk, eggs, rice" value={name} onChange={(e) => setName(e.target.value)} className="h-11 flex-1" data-testid="list-add-input" />
        {hid && live && (
          <Button variant="ghost" type="button" aria-pressed={shared} aria-label={shared ? "Adding to the shared list. Tap to keep it private" : "Adding privately. Tap to share it"} onClick={() => setShared((v) => !v)} data-testid="list-scope"
            className={`justify-start whitespace-normal font-normal p-0 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${shared ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}>
            {shared ? <Users className="h-[18px] w-[18px]" aria-hidden="true" /> : <Lock className="h-[18px] w-[18px]" aria-hidden="true" />}
          </Button>
        )}
        <Button type="submit" className="h-11" data-testid="list-add">Add</Button>
      </form>
      {hid && live && <p className="text-xs text-muted-foreground" data-testid="list-scope-note">{shared ? "New items go to Shared. Tap the people icon to keep one private." : "New items are private. Only you see them."}</p>}
      {hid && !live && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100" data-testid="list-paused">The household is paused because the owner&apos;s Pro ended. You can read the shared list. It works again when Pro returns.</p>}
      {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert" data-testid="list-error">{error}</p>}

      {shown.length === 0 ? (
        <p className="py-2 text-center text-sm text-muted-foreground" data-testid="list-empty">{rows.length === 0 ? "Your list is empty. Add what you need to buy." : "Nothing here."}</p>
      ) : (
        <ul className="rounded-xl border" data-testid="list-items">
          {shown.map((r) => (
            <li key={r.id} className="flex items-center gap-1 border-b px-2 last:border-b-0" data-testid="list-item" data-done={r.done ? "yes" : "no"} data-shared={r.household_id ? "yes" : "no"}>
              <Button variant="ghost" type="button" onClick={() => tick(r)} disabled={locked(r)} aria-label={`${r.done ? "Mark not bought" : "Mark bought"}: ${r.name}`} data-testid="list-tick" className="justify-start whitespace-normal font-normal p-0 flex h-14 w-11 shrink-0 items-center justify-center disabled:opacity-50">
                <span className={`flex h-6 w-6 items-center justify-center rounded-md border-2 ${r.done ? "border-emerald-600 bg-emerald-600 text-white" : "border-muted-foreground"}`}>{r.done && <Check className="h-4 w-4" aria-hidden="true" />}</span>
              </Button>
              <div className="min-w-0 flex-1 py-2">
                <b className={`block truncate text-[15px] font-normal ${r.done ? "text-muted-foreground line-through" : ""}`}>{r.name}</b>
                <span className="block text-xs text-muted-foreground">{r.household_id ? (r.done ? `${nameOf(r.done_by ?? null)} bought it` : `${nameOf(r.added_by ?? r.user_id)} added`) : "Only you see this"}</span>
              </div>
              {hid && (r.household_id
                ? <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">Shared</span>
                : <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" aria-hidden="true" />Private</span>)}
              <Button variant="ghost" type="button" onClick={() => remove(r)} disabled={locked(r)} aria-label={`Remove ${r.name}`} data-testid="list-remove" className="justify-start whitespace-normal font-normal p-0 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-accent disabled:opacity-50"><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
            </li>
          ))}
        </ul>
      )}
      {shown.some((r) => r.done && !locked(r)) && <Button variant="outline" className="h-11 w-full" onClick={clearBought} data-testid="list-clear">Clear bought items</Button>}
    </SetupCard>
  );
}
