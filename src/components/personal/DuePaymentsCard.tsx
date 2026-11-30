"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Home, Landmark, Repeat, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Money } from "@/components/ui/money";
import { IconTile } from "@/components/ui/icon-tile";
import { MarkPaidSheet } from "@/components/personal/MarkPaidSheet";
import { UtilityIcon } from "@/components/personal/utility-ui";
import { useUtilityBills } from "@/lib/personal/use-utility-bills";
import { fetchFixedCosts } from "@/lib/personal/budget-data";
import { dueGroup, duePayments, dueTotals, dueWords, type DueGroup, type DueItem } from "@/lib/personal/due-payments";
import { INSURANCE_KINDS, type FixedCost } from "@/lib/personal/fixed-costs";
import { kindLabel } from "@/lib/personal/utilities";
import type { Sub } from "@/lib/subscriptions";
import { cn, formatDate, todayISO } from "@/lib/utils";

const SHOWN = 5;
const GROUP_TEXT: Record<DueGroup, string> = { overdue: "Overdue", week: "This week", later: "Later" };
const pillCls = (days: number) => days < 0 ? "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200" : days <= 3 ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-muted text-muted-foreground";

function Icon({ item }: { item: DueItem }) {
  if (item.source === "utility") return <UtilityIcon kind={item.kind ?? "other"} className="h-10 w-10 rounded-xl" />;
  if (item.source === "subscription") return <IconTile tone="subscriptions" className="h-10 w-10 rounded-xl"><Repeat className="h-5 w-5" /></IconTile>;
  const insurance = (INSURANCE_KINDS as readonly string[]).includes(item.id.slice(6));
  return <IconTile tone="fixed" className="h-10 w-10 rounded-xl">{insurance ? <ShieldCheck className="h-5 w-5" /> : item.id.includes("mortgage") ? <Home className="h-5 w-5" /> : <Landmark className="h-5 w-5" />}</IconTile>;
}

/**
 * Home, under the budget: what you have to pay in the next 30 days, soonest first, late ones on top. Utility bills have a quick
 * Mark paid; mortgage, loans, insurance and subscriptions are shown and open their own page.
 */
export function DuePaymentsCard({ subs }: { subs: Sub[] | null }) {
  const { rows, reload } = useUtilityBills();
  const [costs, setCosts] = useState<FixedCost[] | null>(null);
  const [all, setAll] = useState(false);
  const [paying, setPaying] = useState<DueItem | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const today = todayISO();

  useEffect(() => {
    let alive = true;
    fetchFixedCosts(createClient()).then((r) => { if (alive) setCosts(r.costs); }).catch(() => { if (alive) setCosts([]); });
    return () => { alive = false; };
  }, []);

  const items = useMemo(() => duePayments({ bills: rows ?? [], costs: costs ?? [], subs: subs ?? [], today }), [rows, costs, subs, today]);
  if (rows === null || costs === null) return <div className="min-h-[120px] animate-pulse rounded-2xl bg-muted/60" aria-hidden="true" data-testid="due-loading" />;
  if (!items.length) return null;

  const totals = dueTotals(items);
  const shown = all ? items : items.slice(0, SHOWN);
  const groups = (Object.keys(GROUP_TEXT) as DueGroup[]).map((g) => ({ g, list: shown.filter((i) => dueGroup(i.days) === g) })).filter((x) => x.list.length);

  return (
    <section aria-labelledby="due-title" data-testid="due-payments" className="rounded-2xl border bg-card p-4 shadow-sm">
      <h2 id="due-title" className="text-lg font-bold">Due payments</h2>
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className={cn("rounded-lg px-3 py-2", totals.overdue > 0 ? "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200" : "bg-muted")} data-testid="due-overdue-total">
          <div className="text-xs">Overdue</div><div className="text-base font-bold tabular-nums"><Money amount={totals.overdue} currency={totals.currency} className="text-base" /></div>
        </div>
        <div className="rounded-lg bg-muted px-3 py-2" data-testid="due-all-total">
          <div className="text-xs text-muted-foreground">Next 30 days</div><div className="text-base font-bold tabular-nums"><Money amount={totals.all} currency={totals.currency} className="text-base" /></div>
        </div>
      </div>
      {done && <p role="status" className="mt-2 rounded-lg bg-green-50 px-3 py-2 text-[13px] font-semibold text-green-900 dark:bg-green-950 dark:text-green-200" data-testid="due-done">{done}</p>}
      {groups.map(({ g, list }) => (
        <div key={g} className="mt-3">
          <h3 className="text-xs font-semibold text-muted-foreground">{GROUP_TEXT[g]}</h3>
          <ul className="mt-1 divide-y border-t">
            {list.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2.5" data-testid="due-row">
                <Link href={i.href} className="flex min-w-0 flex-1 items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Icon item={i} />
                  <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{i.title}</b><span className="block truncate text-xs text-muted-foreground">{i.note} · {formatDate(i.date)}</span></span>
                  <span className="shrink-0 text-right"><span className="block text-[15px] font-bold tabular-nums"><Money amount={i.amount} currency={i.currency} className="text-[15px]" /></span><span className={cn("inline-block rounded-full px-2 py-0.5 text-[11.5px] font-bold", pillCls(i.days))}>{dueWords(i.days)}</span></span>
                </Link>
                {i.bill && (
                  <button type="button" onClick={() => setPaying(i)} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Mark ${i.title} paid`} data-testid="due-pay"><Check className="h-5 w-5" aria-hidden="true" /></button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {items.length > SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="due-more">
          <ChevronDown className={cn("h-4 w-4 transition-transform", all && "rotate-180")} aria-hidden="true" />{all ? "Show fewer" : `Show ${items.length - SHOWN} more`}
        </button>
      )}
      {paying?.bill && <MarkPaidSheet bill={paying.bill} onClose={() => setPaying(null)} onSaved={() => { setDone(`${kindLabel(paying.bill!.kind)} marked paid`); setPaying(null); reload(); }} />}
    </section>
  );
}
