"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Receipt, Users } from "lucide-react";
import { PageShell } from "@/components/layout/PageShell";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { IconTile } from "@/components/ui/icon-tile";
import { SetupCard } from "@/components/ui/setup-card";
import { Switch } from "@/components/ui/switch";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/use-cached-query";
import { householdError, useHousehold } from "@/lib/use-household";
import { balanceLine, isSettled, spending, type HReceipt } from "@/lib/personal/household";
import { formatCurrency, todayISO } from "@/lib/utils";

const shift = (month: string, by: number) => { const d = new Date(`${month}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 10); };
const label = (month: string) => new Date(`${month}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" });

/** What each person in the household paid in a month, and with cost sharing on, the balance. */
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
      <BackLink href="/personal/household">Household</BackLink>
      <PageHeader plain icon={<IconTile tone="sharing" className="h-11 w-11"><Receipt className="h-[22px] w-[22px]" /></IconTile>} title="Household spending" description="Receipts either of you marked Household." />
      {error && <p className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" role="alert" data-testid="spending-error">{error}</p>}
      {!st ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : !h || !sp ? (
        <p className="text-sm" data-testid="spending-none">You are not in a household yet. <Link href="/personal/household" className="font-semibold text-primary underline">Open Household</Link></p>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <Button variant="ghost" type="button" onClick={() => setMonth(shift(month, -1))} aria-label="Previous month" data-testid="spending-prev" className="justify-start whitespace-normal font-normal p-0 flex h-11 w-11 items-center justify-center rounded-xl border hover:bg-accent"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
            <p className="text-lg font-semibold" data-testid="spending-month">{label(month)}</p>
            <Button variant="ghost" type="button" onClick={() => setMonth(shift(month, 1))} disabled={month >= thisMonth} aria-label="Next month" data-testid="spending-next" className="justify-start whitespace-normal font-normal p-0 flex h-11 w-11 items-center justify-center rounded-xl border hover:bg-accent disabled:opacity-40"><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
          </div>

          <SetupCard icon={Receipt} title="Who paid" help="Receipts marked Household" bodyClassName="p-4">
          <div className="grid grid-cols-2 gap-3" data-testid="spending-people">
            {sp.people.map((p) => (
              <div key={p.user_id} className="rounded-xl bg-muted p-3" data-testid="spending-person">
                <p className="text-[13px] text-muted-foreground">{p.user_id === st.me ? "You paid" : `${p.name} paid`}</p>
                <p className="text-xl font-semibold">{fmt(p.paid)}</p>
              </div>
            ))}
          </div>
          <p className="flex justify-between border-t pt-3 text-sm"><span className="text-muted-foreground">Household total</span><b data-testid="spending-total">{fmt(sp.total)}</b></p>
          </SetupCard>

          <SetupCard icon={Users} title="Share the cost" help="Split the household receipts" bodyClassName="p-4" data-testid="spending-split">
            <div className="flex min-h-12 items-center justify-between gap-3">
              <div><b className="block text-[15px]">Share the cost</b><span className="block text-xs text-muted-foreground" data-testid="spending-split-note">{h.split_on ? "Equal split. Your budget counts your share of these receipts." : owner ? "Off. Your budgets keep what each of you paid." : "Off. Only the owner can change this."}</span></div>
              <Switch checked={h.split_on} onChange={(v) => call("household_set_split", { p_on: v })} label="Share the cost" disabled={!owner || busy || !h.active} testId="spending-split-switch" />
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
                <Link href="/personal/household/shared" className="flex min-h-11 items-center justify-center rounded-xl border text-sm font-semibold text-primary hover:bg-accent" data-testid="spending-shared-link">Open shared costs</Link>
              </div>
            )}
          </SetupCard>

          <SetupCard icon={Receipt} title="Receipts" help={label(month)} bodyClassName="px-4 py-2">
          {sp.counted.length + sp.left.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground" data-testid="spending-empty">No household receipts in {label(month)}. Open a receipt and turn on Household.</p>
          ) : (
            <ul data-testid="spending-list">
              {[...sp.counted, ...sp.left].map((r) => (
                <li key={r.id} className="flex min-h-14 items-center justify-between gap-3 border-b px-3 last:border-b-0" data-testid="spending-row">
                  <span className="min-w-0"><b className="block truncate text-sm">{r.store}</b><span className="block text-xs text-muted-foreground">{day(r.purchase_date)}, {nameOf(r.paid_by).toLowerCase() === "you" ? "you paid" : `${nameOf(r.paid_by)} paid`}</span></span>
                  <span className="shrink-0 text-sm">{formatCurrency(r.total, r.currency)}</span>
                </li>
              ))}
            </ul>
          )}
          </SetupCard>
          {sp.left.length > 0 && <p className="text-xs text-muted-foreground" data-testid="spending-left">{sp.left.length} receipt{sp.left.length === 1 ? " is" : "s are"} in another currency and left out of the totals.</p>}
        </>
      )}
    </PageShell>
  );
}
