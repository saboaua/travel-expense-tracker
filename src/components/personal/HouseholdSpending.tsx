"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { PageShell } from "@/components/layout/PageShell";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/personal/HouseholdMark";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/use-cached-query";
import { householdError, useHousehold } from "@/lib/use-household";
import { balanceLine, isSettled, spending, type HReceipt } from "@/lib/personal/household";
import { formatCurrency, todayISO } from "@/lib/utils";

const shift = (month: string, by: number) => { const d = new Date(`${month}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 10); };
const label = (month: string) => new Date(`${month}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" });

/** What each person in the household paid in a month, and with cost sharing on, who owes whom. */
export function HouseholdSpending() {
  const hhQ = useHousehold();
  const thisMonth = `${todayISO().slice(0, 7)}-01`;
  const [month, setMonth] = useState(thisMonth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const st = hhQ.data;
  const h = st?.household ?? null;
  const rq = useCachedQuery<HReceipt[]>((u) => `${u}:household:month:${month}`, async (sb) => {
    const r = await sb.rpc("household_month", { p_month: month });
    if (r.error) return { data: [] as HReceipt[], error: null };
    return { data: ((r.data ?? []) as HReceipt[]).map((x) => ({ ...x, total: Number(x.total) })), error: null };
  }, [month]);
  const sp = useMemo(() => (st && h ? spending(rq.data ?? [], st.members, h.currency) : null), [rq.data, st, h]);
  const fmt = (n: number) => formatCurrency(n, h?.currency ?? "AWG");
  const owner = !!st && !!h && h.owner_id === st.me;
  const settled = !!st && isSettled(st, month);
  const bal = sp && st?.me && h?.split_on ? balanceLine(sp, st.me, fmt) : null;
  const nameOf = (id: string) => (id === st?.me ? "You" : st?.members.find((m) => m.user_id === id)?.name ?? "Someone");

  async function call(fn: string, args: Record<string, unknown>) {
    setBusy(true); setError(null);
    const { error: e } = await createClient().rpc(fn, args);
    setBusy(false);
    if (e) return setError(householdError(e.message));
    await hhQ.reload();
  }

  return (
    <PageShell size="form" className="space-y-4">
      <Link href="/personal/household" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Household</Link>
      <PageHeader title="Household spending" description="Receipts either of you marked Household." />
      {error && <p className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" role="alert" data-testid="spending-error">{error}</p>}
      {!st ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : !h || !sp ? (
        <p className="rounded-2xl border bg-card p-4 text-sm" data-testid="spending-none">You are not in a household yet. <Link href="/personal/household" className="font-semibold text-primary underline">Open Household</Link></p>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setMonth(shift(month, -1))} aria-label="Previous month" data-testid="spending-prev" className="flex h-11 w-11 items-center justify-center rounded-xl border hover:bg-accent"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
            <p className="text-lg font-semibold" data-testid="spending-month">{label(month)}</p>
            <button type="button" onClick={() => setMonth(shift(month, 1))} disabled={month >= thisMonth} aria-label="Next month" data-testid="spending-next" className="flex h-11 w-11 items-center justify-center rounded-xl border hover:bg-accent disabled:opacity-40"><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
          </div>

          <div className="grid grid-cols-2 gap-3" data-testid="spending-people">
            {sp.people.map((p) => (
              <div key={p.user_id} className="rounded-xl bg-muted p-3" data-testid="spending-person">
                <p className="text-[13px] text-muted-foreground">{p.user_id === st.me ? "You paid" : `${p.name} paid`}</p>
                <p className="text-xl font-semibold">{fmt(p.paid)}</p>
              </div>
            ))}
          </div>
          <p className="flex justify-between border-t pt-3 text-sm"><span className="text-muted-foreground">Household total</span><b data-testid="spending-total">{fmt(sp.total)}</b></p>

          <div className="rounded-2xl border bg-card p-3" data-testid="spending-split">
            <div className="flex min-h-12 items-center justify-between gap-3">
              <div><b className="block text-[15px]">Share the cost</b><span className="block text-xs text-muted-foreground" data-testid="spending-split-note">{h.split_on ? "Equal split. Your budget counts your share of these receipts." : owner ? "Off. Your budgets keep what each of you paid." : "Off. Only the owner can change this."}</span></div>
              <Switch on={h.split_on} onChange={(v) => call("household_set_split", { p_on: v })} label="Share the cost" disabled={!owner || busy || !h.active} testId="spending-split-switch" />
            </div>
            {h.split_on && (
              <div className="mt-2 space-y-2">
                {settled ? <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" data-testid="spending-settled">Settled for {label(month)}</p>
                  : bal ? (
                    <div className={`rounded-xl p-3 ${bal.tone === "owed" ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" : "bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100"}`} data-testid="spending-balance">
                      <p className="text-[13px]">Balance</p><p className="text-xl font-semibold">{bal.text}</p>
                      <p className="text-xs">Each share is {fmt(sp.people[0]?.share ?? 0)}.</p>
                    </div>
                  ) : <p className="rounded-xl bg-muted p-3 text-sm" data-testid="spending-even">Nothing to settle.</p>}
                {!settled && bal && <Button variant="outline" className="h-11 w-full" disabled={busy || !h.active} onClick={() => call("household_settle", { p_month: month })} data-testid="spending-settle">Settle up</Button>}
              </div>
            )}
          </div>

          {sp.counted.length + sp.left.length === 0 ? (
            <p className="rounded-2xl border bg-card p-4 text-center text-sm text-muted-foreground" data-testid="spending-empty">No household receipts in {label(month)}. Open a receipt and turn on Household.</p>
          ) : (
            <ul className="rounded-2xl border bg-card" data-testid="spending-list">
              {[...sp.counted, ...sp.left].map((r) => (
                <li key={r.id} className="flex min-h-14 items-center justify-between gap-3 border-b px-3 last:border-b-0" data-testid="spending-row">
                  <span className="min-w-0"><b className="block truncate text-sm">{r.store}</b><span className="block text-xs text-muted-foreground">{day(r.purchase_date)}, {nameOf(r.paid_by).toLowerCase() === "you" ? "you paid" : `${nameOf(r.paid_by)} paid`}</span></span>
                  <span className="shrink-0 text-sm">{formatCurrency(r.total, r.currency)}</span>
                </li>
              ))}
            </ul>
          )}
          {sp.left.length > 0 && <p className="text-xs text-muted-foreground" data-testid="spending-left">{sp.left.length} receipt{sp.left.length === 1 ? " is" : "s are"} in another currency and left out of the totals.</p>}
        </>
      )}
    </PageShell>
  );
}
