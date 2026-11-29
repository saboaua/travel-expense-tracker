"use client";

import { withColumnFallback } from "@/lib/columns";
import { useMemo } from "react";
import Link from "next/link";
import { ChevronRight, Store, TrendingUp } from "lucide-react";
import { Money } from "@/components/ui/money";
import { IconTile } from "@/components/ui/icon-tile";
import { fetchPriceMatches, fetchPrices, priceMatchesKey, pricesKey } from "@/lib/offline-grocery";
import { priceGlance, type BestGlance, type TrackerGlance } from "@/lib/personal/prices-glance";
import type { MatchDecision } from "@/lib/personal/price-compare";
import type { TrackerRow } from "@/lib/personal/grocery";
import { useCachedQuery } from "@/lib/use-cached-query";
import { formatCurrency } from "@/lib/utils";

const chip = "inline-flex min-h-6 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold";
const RED = "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200";
const GREEN = "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200";
const BLUE = "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200";

function PricesCard({ t, b }: { t: TrackerGlance; b: BestGlance | null }) {
  const fmt = (n: number) => formatCurrency(n, t.currency);
  const line = t.riser && t.faller
    ? <><b>{t.riser.name}</b> went up {t.riser.pct}%{t.riser.store ? ` at ${t.riser.store}` : ""}. <b>{t.faller.name}</b> got cheaper, down {t.faller.pct}%.</>
    : t.riser ? <><b>{t.riser.name}</b> went up {t.riser.pct}%{t.riser.store ? ` at ${t.riser.store}` : ""}.</>
    : t.faller ? <><b>{t.faller.name}</b> got cheaper, down {t.faller.pct}%{t.faller.store ? ` at ${t.faller.store}` : ""}.</>
    : <>Nothing has changed price since your last receipts.</>;
  return (
    <Link href="/personal/groceries/prices" className="group flex w-full min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="glance-prices">
      <span className="flex items-center gap-3">
        <IconTile tone="groceries" className="h-[42px] w-[42px]"><TrendingUp className="h-5 w-5" /></IconTile>
        <span className="min-w-0 flex-1"><span className="block text-base font-extrabold leading-tight">Prices</span><span className="block text-[13px] text-muted-foreground">{t.items} {t.items === 1 ? "item" : "items"} · {t.stores} {t.stores === 1 ? "store" : "stores"}</span></span>
        <ChevronRight className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      </span>
      <span className="flex flex-col gap-2.5" data-testid="glance-tracker">
        <span className="text-[15px] font-semibold leading-snug">{line}</span>
        <span className="flex flex-wrap gap-1.5">
          {t.up > 0 && <span className={`${chip} ${RED}`}>{t.up} cost more</span>}
          {t.down > 0 && <span className={`${chip} ${GREEN}`}>{t.down} got cheaper</span>}
          {t.saveTotal > 0 && <span className={`${chip} ${BLUE}`}>Save about {fmt(t.saveTotal)}</span>}
        </span>
      </span>
      {b && (
        <span className="flex flex-col gap-2.5 border-t pt-3" data-testid="glance-best">
          <span className="text-[15px] font-semibold leading-snug"><b>{b.store}</b> is cheapest for your list: <Money amount={b.total} currency={b.currency} />.</span>
          <span className="flex flex-wrap gap-1.5">
            <span className="inline-flex min-h-6 items-center text-xs text-muted-foreground"><Store className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Your list · {b.listItems} {b.listItems === 1 ? "item" : "items"}</span>
            {b.saving != null && b.saving > 0 && <span className={`${chip} ${GREEN}`}>Saves {formatCurrency(b.saving, b.currency)}</span>}
            {b.priced < b.listItems && <span className={`${chip} border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200`}>{b.priced} of {b.listItems} priced</span>}
          </span>
        </span>
      )}
    </Link>
  );
}

/**
 * The Personal dashboard's Prices card: what moved in the Price tracker, and the cheapest store for your list when you have one.
 * Tapping opens the Prices page. Left out when there is nothing to show.
 */
export function PricesGlance() {
  const prices = useCachedQuery<TrackerRow[]>((uid) => pricesKey(uid), (sb) => fetchPrices(sb), []);
  const matches = useCachedQuery<MatchDecision[]>((uid) => priceMatchesKey(uid), (sb) => fetchPriceMatches(sb), []);
  const listQ = useCachedQuery<{ product_key: string; qty: number }[]>((uid) => `${uid}:basket:list`, async (sb) => {
    const r = await withColumnFallback((cols) => sb.from("shopping_list_items").select(cols).order("created_at"), "id, product_key, name, qty, done", "id, product_key, name, qty");
    return { data: ((r.data ?? []) as unknown as { product_key: string; qty: number; done?: boolean }[]).filter((x) => !x.done), error: r.error };
  }, []);
  const now = useMemo(() => new Date(), []);
  const glance = useMemo(() => priceGlance(prices.data ?? [], matches.data ?? [], listQ.data ?? [], now), [prices.data, matches.data, listQ.data, now]);

  if (!glance.tracker) return null;
  return (
    <section aria-label="Prices" data-testid="prices-glance">
      <PricesCard t={glance.tracker} b={glance.best} />
    </section>
  );
}
