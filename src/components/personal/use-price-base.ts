"use client";

import { useMemo } from "react";
import { fetchPrices, pricesKey, fetchPriceMatches, priceMatchesKey } from "@/lib/offline-grocery";
import { useCachedQuery } from "@/lib/use-cached-query";
import { buildProducts, type MatchDecision } from "@/lib/personal/price-compare";
import type { TrackerRow } from "@/lib/personal/grocery";
import { useCountry } from "@/components/personal/use-country";
import { currencyOfCountry } from "@/lib/country";
import { ONLINE_CURRENCY } from "@/lib/store-prices";

/**
 * What the Prices page search needs: your products in the currency of the country shown, that currency, and the country.
 * Same cached receipts as the Price tracker and the list, so opening the page asks for nothing twice.
 */
export function usePriceBase() {
  const country = useCountry().country;
  const prices = useCachedQuery<TrackerRow[]>((uid) => pricesKey(uid), (sb) => fetchPrices(sb), []);
  const matches = useCachedQuery<MatchDecision[]>((uid) => priceMatchesKey(uid), (sb) => fetchPriceMatches(sb), []);
  const { products } = useMemo(() => buildProducts(prices.data ?? [], matches.data ?? []), [prices.data, matches.data]);
  const currency = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of products) n.set(p.currency, (n.get(p.currency) ?? 0) + p.count);
    return currencyOfCountry(country) ?? [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "USD";
  }, [products, country]);
  const inCur = useMemo(() => products.filter((p) => p.currency === currency), [products, currency]);
  return { country, inCur, currency: products.length || country ? currency : ONLINE_CURRENCY };
}
