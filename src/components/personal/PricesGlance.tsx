"use client";

import { withColumnFallback } from "@/lib/columns";
import { useMemo } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, Store, TrendingUp } from "lucide-react";
import { Money } from "@/components/ui/money";
import { SetupCard } from "@/components/ui/setup-card";
import { fetchPriceMatches, fetchPrices, priceMatchesKey, pricesKey } from "@/lib/offline-grocery";
import { priceGlance, type BestGlance, type Mover, type TrackerGlance } from "@/lib/personal/prices-glance";
import type { MatchDecision } from "@/lib/personal/price-compare";
import type { TrackerRow } from "@/lib/personal/grocery";
import { useCachedQuery } from "@/lib/use-cached-query";
import { formatCurrency } from "@/lib/utils";

const pill = "inline-flex min-h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold";
const RED = "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200";
const GREEN = "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200";
const BLUE = "bg-primary/10 text-primary";
const PRICES = "/personal/groceries/prices";
const rowLink = "flex min-w-0 items-center gap-3 rounded-xl bg-muted/50 px-3.5 py-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** One item that moved: its name, where, and how far it went (up is red, down is green). */
function MoverRow({ m, up }: { m: Mover; up: boolean }) {
  const Arrow = up ? ChevronUp : ChevronDown;
  return (
    <Link href={PRICES} className={rowLink} data-testid={up ? "glance-riser" : "glance-faller"}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold leading-tight">{m.name}</span>
        <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{m.store || (up ? "Went up" : "Recent price drop")}</span>
      </span>
      <span className={`${pill} ${up ? RED : GREEN}`}><Arrow className="h-3.5 w-3.5" aria-hidden="true" />{up ? "+" : "-"}{m.pct}%</span>
    </Link>
  );
}

function PricesCard({ t, b }: { t: TrackerGlance; b: BestGlance | null }) {
  const fmt = (n: number) => formatCurrency(n, t.currency);
  return (
    <SetupCard
      icon={TrendingUp}
      headingId="prices-glance-title"
      data-testid="glance-prices"
      title="Prices"
      help={`${t.items} ${t.items === 1 ? "item" : "items"} · ${t.stores} ${t.stores === 1 ? "store" : "stores"}`}
      end={<Link href={PRICES} className="inline-flex h-8 items-center rounded-full bg-white px-3.5 text-xs font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="glance-see-all">See all</Link>}
      bodyClassName="space-y-3"
    >
      <div className="space-y-2.5" data-testid="glance-tracker">
        {t.riser && <MoverRow m={t.riser} up />}
        {t.faller && <MoverRow m={t.faller} up={false} />}
        {!t.riser && !t.faller && <p className="text-[15px] font-semibold leading-snug">Nothing has changed price since your last receipts.</p>}
        {(t.up > 0 || t.down > 0 || t.saveTotal > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-1">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-semibold">
              {t.up > 0 && <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-red-600" aria-hidden="true" />{t.up} cost more</span>}
              {t.down > 0 && <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />{t.down} got cheaper</span>}
            </span>
            {t.saveTotal > 0 && <span className={`${pill} ${BLUE} min-h-8 px-3.5 text-[13px]`}>Save ~{fmt(t.saveTotal)}</span>}
          </div>
        )}
      </div>
      {b && (
        <Link href="/personal/groceries/basket" className="flex min-w-0 items-center gap-3 border-t pt-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="glance-best">
          <Store className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-bold leading-tight">{b.store}</span>
            <span className="mt-0.5 block text-[13px] text-muted-foreground">Cheapest for your list · {b.listItems} {b.listItems === 1 ? "item" : "items"}</span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1">
            <Money amount={b.total} currency={b.currency} className="text-lg" />
            {b.saving != null && b.saving > 0 && <span className={`${pill} ${GREEN}`}>Saves {formatCurrency(b.saving, b.currency)}</span>}
            {b.priced < b.listItems && <span className={`${pill} bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200`}>{b.priced} of {b.listItems} priced</span>}
          </span>
        </Link>
      )}
    </SetupCard>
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
    <div data-testid="prices-glance">
      <PricesCard t={glance.tracker} b={glance.best} />
    </div>
  );
}
