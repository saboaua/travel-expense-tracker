"use client";

import { countryForShared } from "@/lib/country";
import { useMemo, useState } from "react";
import { Money } from "@/components/ui/money";
import { Search, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { useOnline } from "@/lib/use-online";
import { searchBestPrices, type OfferSource, type PriceGroup } from "@/lib/personal/best-prices";
import { searchCommunity, type CommunityRow } from "@/lib/personal/community";
import type { Product } from "@/lib/personal/price-compare";
import { ONLINE_CURRENCY, type OnlineMatch } from "@/lib/store-prices";

const SOURCE_CLS: Record<OfferSource, string> = {
  own: "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-200",
  community: "bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-200",
  list: "bg-teal-100 text-teal-900 dark:bg-teal-500/20 dark:text-teal-200",
  online: "bg-indigo-100 text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-200",
};

/** Best Prices: look up any item and see the cheapest place, from your receipts, the community and the online price lists. */
export function PriceSearch({ products, currency, country = null, onQuery, trailing }: { products: Product[]; currency: string; country?: string | null; /** Tells the page what is typed, so it can narrow your own items as you type */ onQuery?: (q: string) => void; /** Sits after the field in the same row (the Add menu) */ trailing?: React.ReactNode }) {
  const online = useOnline();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // What the search found outside your receipts. The list is worked out from it and your products, so receipts that finish loading later are included.
  const [found, setFound] = useState<{ text: string; community: CommunityRow[]; shops: OnlineMatch[] } | null>(null);
  const groups = useMemo<PriceGroup[] | null>(() => (found ? searchBestPrices({ q: found.text, products, community: found.community, online: found.shops, currency }) : null), [found, products, currency]);
  const [asked, setAsked] = useState("");

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = q.trim();
    if (text.length < 2) return;
    setBusy(true); setErr(null);
    let community: CommunityRow[] = [];
    let shops: OnlineMatch[] = [];
    if (online) {
      const [c, o] = await Promise.all([
        searchCommunity(createClient(), { q: text, names: [text] }, countryForShared(currency, country)),
        currency === ONLINE_CURRENCY
          ? fetch("/api/store-prices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ search: text }) })
              .then(async (r) => (r.ok ? (((await r.json()) as { results?: OnlineMatch[] }).results ?? []) : []))
              .catch(() => [] as OnlineMatch[])
          : Promise.resolve([] as OnlineMatch[]),
      ]);
      community = c; shops = o;
    } else setErr("You are offline, so only your own receipts are searched.");
    setFound({ text, community, shops });
    setAsked(text);
    setBusy(false);
  };

  const clear = () => { setFound(null); setErr(null); setAsked(""); };
  const showResults = !!found || !!err;

  return (
    <div data-testid="price-search" className="space-y-3">
      <form onSubmit={run} className="flex gap-2" role="search">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={q} onChange={(e) => { setQ(e.target.value); onQuery?.(e.target.value); }} placeholder="Search any price" className="h-11 pl-9 pr-24" aria-label="Search a price" data-testid="price-search-input" enterKeyHint="search" />
          {q.trim().length >= 2 && <button type="submit" disabled={busy} className="absolute right-1.5 top-1.5 inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{busy ? "…" : "Search"}</button>}
        </div>
        {trailing}
      </form>
      {showResults && (
    <Card><CardContent className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{asked ? <>Prices for “{asked}”</> : "Prices"}</p><button type="button" onClick={clear} aria-label="Close the results" className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" aria-hidden="true" /></button></div>
      {err && <Alert variant="info">{err}</Alert>}
      {groups && groups.length === 0 && <p className="text-sm text-muted-foreground" data-testid="price-search-empty">No price found for “{asked}”. Community prices appear as soon as one shopper has paid for the item.</p>}
      <div className="space-y-4" data-testid="price-search-results">
        {groups?.map((g) => (
          <div key={g.key} className="space-y-1.5">
            <p className="text-xs font-bold text-muted-foreground">{g.name}{g.size ? ` ${g.size}` : ""} · {g.offers.length} price{g.offers.length === 1 ? "" : "s"}</p>
            {g.offers.map((o) => (
              <div key={`${o.store}|${o.source}`} data-testid="price-offer" className={`flex items-center justify-between gap-2 rounded-xl p-2.5 ${o.best ? "border-2 border-emerald-600 bg-emerald-50 dark:bg-emerald-500/10" : "border"}`}>
                <span className="min-w-0"><b className="block truncate">{o.store}</b><span className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${SOURCE_CLS[o.source]}`}>{o.note}</span></span>
                <span className="shrink-0 text-right"><b className={`block text-lg tabular-nums ${o.best ? "text-emerald-800 dark:text-emerald-300" : ""}`}><Money amount={o.price} currency={g.currency} /></b>{o.best && <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">Best price</span>}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Includes your receipts, community prices (the middle price shoppers paid, nobody can be identified) and online price lists. Works whether or not you share your own prices.</p>
    </CardContent></Card>
      )}
    </div>
  );
}
