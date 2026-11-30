"use client";

import { TileButton } from "@/components/ui/TileButton";
import { TrendingUp } from "lucide-react";
import { setupNeeded } from "@/lib/setup-message";
import { Money } from "@/components/ui/money";
import { Select } from "@/components/ui/select";
import { Alert } from "@/components/ui/alert";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowDown, ArrowLeft, ArrowUp, Bell, BellRing, ChevronDown, ChevronUp, ExternalLink, Globe, Link2, Minus, Plus, Search, Store, Tag } from "lucide-react";
import { Sparkline } from "@/components/personal/Sparkline";
import { PriceChart, STORE_COLORS } from "@/components/personal/PriceChart";
import type { TrackerRow } from "@/lib/personal/grocery";
import { buildProducts, matchesFilter, pairOf, priceSummary, type MatchDecision, type PriceFilter, type Product, type StoreSummary } from "@/lib/personal/price-compare";
import { fetchPriceMatches, fetchPrices, priceMatchesKey, pricesKey } from "@/lib/offline-grocery";
import { useCachedQuery } from "@/lib/use-cached-query";
import { useOnline } from "@/lib/use-online";
import { createClient } from "@/lib/supabase/client";
import { countryForShared } from "@/lib/country";
import { useCountry } from "@/components/personal/use-country";
import { groupCommunity, priceListLabel, productKey, searchCommunity, shopperLabel, type CommunityRow } from "@/lib/personal/community";
import { lookupNames, matchCommunity } from "@/lib/personal/product-match";
import { productOffers, type Offer } from "@/lib/personal/best-prices";
import { OfflineNotice } from "@/components/OfflineNotice";
import { LevelUpNotice } from "@/components/profile/LevelUpNotice";
import { formatCurrency, formatDate } from "@/lib/utils";
import { compareOnline, FILE_STORES, OLD_FILE_DAYS, ONLINE_CURRENCY, STORE_IDS, STORES, type OnlineMatch, type OnlineVerdict, type StoreId } from "@/lib/store-prices";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { WatchSheet } from "@/components/personal/WatchSheet";
import { usePriceWatches } from "@/lib/use-price-watches";
import { lastPaid, ruleWords, type Watch } from "@/lib/personal/price-watch";

type Sort = "saving" | "increase" | "recent" | "purchases" | "name";

const chipBase = "inline-flex min-h-6 items-center gap-0.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold";
const RED = "bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-200";
const GREEN = "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200";

/** Always an arrow and a number, never colour alone. */
function Change({ pct }: { pct: number | null }) {
  if (pct == null) return <span className={`${chipBase} bg-muted text-muted-foreground`}>new</span>;
  if (pct > 0.5) return <span className={`${chipBase} ${RED}`}><ArrowUp className="h-3 w-3" aria-hidden="true" /><span className="sr-only">Up </span>{pct}%</span>;
  if (pct < -0.5) return <span className={`${chipBase} ${GREEN}`}><ArrowDown className="h-3 w-3" aria-hidden="true" /><span className="sr-only">Down </span>{Math.abs(pct)}%</span>;
  return <span className={`${chipBase} bg-muted text-muted-foreground`}><Minus className="h-3 w-3" aria-hidden="true" />same</span>;
}
const Cheapest = () => <span className={`${chipBase} ${GREEN}`}><Tag className="h-3 w-3" aria-hidden="true" />Cheapest</span>;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const heading = "text-xs font-bold uppercase tracking-wide text-muted-foreground";
const ONLINE_CHIP = "bg-indigo-100 text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-200";
const OnlineChip = () => <span className={`${chipBase} ${ONLINE_CHIP}`}>Online</span>;

type OnlineData = { matches: Record<string, OnlineMatch[]>; enabled: StoreId[]; stores: { id: StoreId; name: string; site?: string; checkedAt: string | null }[]; setup?: string };
const shopLink = (url: string | null) => (url && /^https:\/\/(shop\.superfoodaruba\.com|shop\.lingandsons\.com)\//.test(url) ? url : null);

export function GroceryPrices({ embedded = false, query: pageQuery = "" }: { embedded?: boolean; /** When embedded, what is typed in the page's one search box */ query?: string } = {}) {
  const { data, loading, error, savedAt } = useCachedQuery<TrackerRow[]>((uid) => pricesKey(uid), (sb) => fetchPrices(sb), []);
  const matchesQ = useCachedQuery<MatchDecision[]>((uid) => priceMatchesKey(uid), (sb) => fetchPriceMatches(sb), []);
  const online = useOnline();
  const rows = useMemo(() => data ?? [], [data]);
  const decisions = useMemo(() => matchesQ.data ?? [], [matchesQ.data]);
  const [query, setQuery] = useState("");
  const [more, setMore] = useState(false);
  const [currency, setCurrency] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("saving");
  const [filter, setFilter] = useState<PriceFilter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [onlineData, setOnlineData] = useState<OnlineData | null>(null);
  const [onlineTick, setOnlineTick] = useState(0);
  const watchesQ = usePriceWatches();
  const watches = useMemo(() => watchesQ.data ?? [], [watchesQ.data]);
  const [watching, setWatching] = useState<Product | null>(null);

  const { products, suggestions } = useMemo(() => buildProducts(rows, decisions), [rows, decisions]);
  const currencies = useMemo(() => [...new Set(products.map((p) => p.currency))], [products]);
  const cur = currency || currencies[0] || "USD";
  const inCur = useMemo(() => products.filter((p) => p.currency === cur), [products, cur]);
  const summary = useMemo(() => priceSummary(inCur), [inCur]);
  const multi = inCur.filter((p) => p.stores.length > 1).length;
  const suggestion = suggestions.find((s) => s.keyA.startsWith(`${cur}|`));


  const fmt = (n: number) => formatCurrency(n, cur);

  // Online shop prices (only for AWG, the currency the shops use). They sit beside what you paid and are never added to it.
  const wantKey = useMemo(() => (cur === ONLINE_CURRENCY ? inCur.map((p) => `${p.key}~${p.names.map((n) => n.name).join("~")}`).join("|") : ""), [cur, inCur]);
  useEffect(() => {
    if (!wantKey || !online) return;
    let off = false;
    (async () => {
      try {
        const res = await fetch("/api/store-prices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ products: inCur.map((p) => ({ key: p.key, names: p.names.map((n) => n.name) })) }) });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as OnlineData;
        if (!off) setOnlineData(j);
      } catch { /* the tracker works without them */ }
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wantKey is the list of products asked about
  }, [wantKey, online, onlineTick]);


  // Community prices (the middle price of 3 or more people) for the same products, beside what you paid. Works whether or not you share.
  const [commRows, setCommRows] = useState<CommunityRow[]>([]);
  const { country } = useCountry();
  const commKeys = useMemo(() => inCur.map((p) => productKey(p)).slice(0, 600), [inCur]);
  const commNames = useMemo(() => lookupNames(inCur.slice(0, 600)), [inCur]);
  useEffect(() => {
    if (!online || commKeys.length === 0) return;
    let off = false;
    searchCommunity(createClient(), { keys: commKeys, names: commNames }, countryForShared(cur, country)).then((rows) => { if (!off) setCommRows(rows); }, () => {});
    return () => { off = true; };
  }, [online, commKeys, commNames, country, cur]);
  // The cheapest shared price for each product, however the other shop prints the name (see product-match.ts)
  const community = useMemo(() => {
    const m = new Map<string, { store: string; price: number; confirmed: boolean; label: string }>();
    for (const p of inCur) {
      const low = groupCommunity(matchCommunity(p, commRows)).flatMap((g) => g.stores).sort((a, b) => a.price - b.price)[0];
      const paid = p.stores[0]?.latest.price ?? p.stats.last;
      if (low && low.price < paid) m.set(p.key, { store: low.store, price: low.price, confirmed: low.confirmed, label: low.trusted ? priceListLabel(low.listedOn) : shopperLabel(low.reporters, low.confirmed) });
    }
    return m;
  }, [commRows, inCur]);
  // Every shop's price for each product, cheapest first: what you paid, community and admin price lists, online lists
  const offersBy = useMemo(() => new Map(inCur.map((p) => [p.key, productOffers(p, commRows, cur === ONLINE_CURRENCY ? onlineData?.matches[p.key] ?? [] : [])])), [inCur, commRows, cur, onlineData]);

  const verdicts = useMemo(() => {
    const m = new Map<string, OnlineVerdict>();
    if (!onlineData) return m;
    for (const p of inCur) {
      const found = onlineData.matches[p.key];
      if (found?.length) m.set(p.key, compareOnline(p.stores[0]?.latest.price ?? p.stats.last, found));
    }
    return m;
  }, [onlineData, inCur]);
  const cheaperOnline = useMemo(() => inCur.filter((p) => verdicts.get(p.key)?.cheaper).length, [inCur, verdicts]);
  const elsewhereCount = useMemo(() => inCur.filter((p) => p.saving || verdicts.get(p.key)?.cheaper || community.has(p.key)).length, [inCur, verdicts, community]);

  const list = useMemo(() => {
    const q = (embedded ? pageQuery : query).trim().toLowerCase();
    const by: Record<Sort, (a: Product, b: Product) => number> = {
      saving: (a, b) => (b.saving?.amount ?? 0) - (a.saving?.amount ?? 0) || (b.changePct ?? -Infinity) - (a.changePct ?? -Infinity),
      increase: (a, b) => (b.changePct ?? -Infinity) - (a.changePct ?? -Infinity),
      recent: (a, b) => b.lastDate.localeCompare(a.lastDate),
      purchases: (a, b) => b.count - a.count,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return inCur.filter((p) => (filter === "elsewhere" ? !!(p.saving || verdicts.get(p.key)?.cheaper || community.has(p.key)) : matchesFilter(p, filter)) && (!q || p.names.some((n) => n.name.toLowerCase().includes(q)) || p.name.toLowerCase().includes(q))).sort(by[sort]);
  }, [inCur, query, pageQuery, embedded, sort, filter, verdicts, community]);

  const answerOnline = useCallback(async (productKey: string, m: OnlineMatch, same: boolean) => {
    setNote(null);
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    const uid = session?.user.id;
    if (!uid) { setNote("Sign in again to save this."); return; }
    const { error: e } = await supabase.from("grocery_online_matches").upsert({ user_id: uid, product_key: productKey, store: m.store, item_id: m.itemId, same }, { onConflict: "user_id,product_key,store,item_id" });
    if (e) { setNote(/relation|schema cache/i.test(e.message) ? setupNeeded("Saving your answers","migration_store_prices.sql") : "Could not save that. Try again."); return; }
    setOnlineTick((n) => n + 1);
  }, []);

  const toggleStore = useCallback(async (id: StoreId, on: boolean) => {
    const current = onlineData?.enabled ?? STORE_IDS;
    const next = STORE_IDS.filter((s) => (s === id ? on : current.includes(s)));
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    const uid = session?.user.id;
    if (!uid) return;
    const { error: e } = await supabase.from("grocery_online_prefs").upsert({ user_id: uid, stores: next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (e) { setNote("Could not save that. Try again."); return; }
    setOnlineTick((n) => n + 1);
  }, [onlineData]);

  async function answer(pairs: [string, string][], same: boolean) {
    setNote(null);
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    const uid = session?.user.id;
    if (!uid) { setNote("Sign in again to save this."); return; }
    const { error: e } = await supabase.from("grocery_price_matches").upsert(
      pairs.map(([a, b]) => { const [key_a, key_b] = pairOf(a, b); return { user_id: uid, key_a, key_b, same }; }),
      { onConflict: "user_id,key_a,key_b" },
    );
    if (e) { setNote(/relation|schema cache/i.test(e.message) ? setupNeeded("Saving your answers","migration_price_matches.sql") : "Could not save that. Try again."); return; }
    await matchesQ.reload();
  }

  const tile = (id: PriceFilter, n: number, label: string, sub: string, color: string) => (
    <button type="button" key={id} onClick={() => setFilter(filter === id ? "all" : id)} aria-pressed={filter === id}
      className={`min-w-0 flex-1 rounded-xl border bg-card p-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:p-4 ${filter === id ? "ring-2 ring-primary" : ""}`}>
      <span className="flex items-baseline gap-2"><span className={`text-2xl font-bold leading-none sm:text-3xl ${color}`}>{n}</span><span className="text-sm font-semibold">{label}</span></span>
      <span className="mt-1.5 hidden text-[13px] leading-snug text-muted-foreground sm:block">{sub}</span>
    </button>
  );
  const pill = (id: PriceFilter, label: string, n?: number) => (
    <button type="button" key={id} onClick={() => setFilter(id)} aria-pressed={filter === id}
      className={`min-h-10 whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${filter === id ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-accent"}`}>
      {label}{n != null ? ` ${n}` : ""}
    </button>
  );

  return (
    <div className={embedded ? "space-y-4" : `${PAGE_WIDTH.wide} space-y-4 p-4 pb-28 md:p-8`}>
      <LevelUpNotice />
      {!embedded && (
        <div className="flex items-center justify-between gap-3">
          <Link href="/personal/groceries" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Groceries</Link>
        </div>
      )}
      {embedded ? (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-sm text-muted-foreground">{inCur.length} item{inCur.length === 1 ? "" : "s"} · {summary.stores} store{summary.stores === 1 ? "" : "s"}{onlineData && onlineData.enabled.length > 0 && cur === ONLINE_CURRENCY ? ` · ${onlineData.enabled.length} online` : ""} · {cur}</p>
          <div className="flex shrink-0 gap-2">
            <Select className="h-11 w-auto min-w-fit px-2" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              <option value="saving">Biggest saving</option>
              <option value="increase">Biggest price increase</option>
              <option value="recent">Most recent</option>
              <option value="purchases">Most purchased</option>
              <option value="name">Name</option>
            </Select>
            {currencies.length > 1 && (
              <Select className="h-11 w-auto min-w-fit px-2" value={cur} onChange={(e) => setCurrency(e.target.value)} aria-label="Currency">
                {currencies.map((c) => <option key={c}>{c}</option>)}
              </Select>
            )}
          </div>
        </div>
      ) : (
      <div className="flex items-center justify-between gap-3">
        <div>
          {!embedded && <h1 className="flex items-center gap-3 text-2xl font-bold md:text-3xl"><TileButton id="prices" icon={TrendingUp} tone="groceries" />Price tracker</h1>}
          <p className="mt-1 text-sm text-muted-foreground">{inCur.length} item{inCur.length === 1 ? "" : "s"} · {summary.stores} store{summary.stores === 1 ? "" : "s"}{onlineData && onlineData.enabled.length > 0 && cur === ONLINE_CURRENCY ? ` · ${onlineData.enabled.length} online` : ""} · {cur}</p>
          <Link href="/personal/groceries/watches" className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary" data-testid="tracker-watches"><Bell className="h-4 w-4" aria-hidden="true" />Price watches{watches.length > 0 ? ` (${watches.length})` : ""}</Link>
        </div>
        <div className="flex gap-2">
          <Link href="/personal/groceries/price-check"><Button variant="outline" className="h-11 gap-2" data-testid="tracker-price-check"><Plus className="h-4 w-4" /> <span className="sm:hidden">Price</span><span className="hidden sm:inline">Add a price</span></Button></Link>
        <Link href="/personal/groceries/new"><Button className="h-11 gap-2"><Plus className="h-4 w-4" /> <span className="sm:hidden">Scan</span><span className="hidden sm:inline">Scan receipt</span></Button></Link>
        </div>
      </div>

      )}

      <OfflineNotice savedAt={savedAt} />
      {error && <Alert>{error}</Alert>}
      {note && <Alert>{note}</Alert>}

      {inCur.length > 0 && (
        <div className="flex gap-2 sm:gap-3" data-testid="price-tiles">
          {tile("up", summary.up, "Cost more", "than last time at the same store", "text-red-800 dark:text-red-300")}
          {tile("down", summary.down, "Got cheaper", "than last time at the same store", "text-emerald-800 dark:text-emerald-300")}
          {tile("elsewhere", elsewhereCount, "Cheaper elsewhere", cheaperOnline > 0 ? `Includes ${cheaperOnline} cheaper online` : summary.saveTotal > 0 ? `Switch stores and save about ${fmt(summary.saveTotal)} on these` : "Same price everywhere so far", "text-blue-800 dark:text-blue-300")}
        </div>
      )}

      {suggestion && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 dark:border-blue-900 dark:bg-blue-950/40" data-testid="price-suggestion">
          <p className="flex items-center gap-2 text-sm font-bold text-blue-900 dark:text-blue-200"><Link2 className="h-4 w-4" aria-hidden="true" />Same product?</p>
          <p className="mt-1.5 text-[15px] leading-relaxed">
            <b>{suggestion.a.name}</b> <span className="text-muted-foreground">({suggestion.a.stores.join(", ")})</span> and <b>{suggestion.b.name}</b> <span className="text-muted-foreground">({suggestion.b.stores.join(", ")})</span> look alike. Combine them to compare prices?
          </p>
          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <Button className="h-11" disabled={!online} onClick={() => answer([[suggestion.keyA, suggestion.keyB]], true)} data-testid="price-suggestion-yes">Yes, combine</Button>
            <Button variant="outline" className="h-11" disabled={!online} onClick={() => answer([[suggestion.keyA, suggestion.keyB]], false)}>No, keep apart</Button>
          </div>
          {!online && <p className="mt-2 text-xs text-muted-foreground">Needs a connection to save your answer.</p>}
          {suggestions.length > 1 && <Link href="/personal/groceries/prices/check" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-2 hover:underline" data-testid="price-check-all">Check all {suggestions.length} matches</Link>}
        </div>
      )}

      <div className={embedded ? "flex flex-wrap gap-2" : "-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"}>
        {pill("all", "All", inCur.length)}
        {pill("up", "Went up", summary.up)}
        {pill("down", "Went down", summary.down)}
        {embedded && !more && filter !== "stores" ? (
          <button type="button" onClick={() => setMore(true)} aria-expanded={false} data-testid="chips-more" className="min-h-10 whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">More</button>
        ) : (
          <>
            {pill("stores", "Compare stores", multi)}
            {embedded && <Link href="/personal/groceries/watches" className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full border bg-card px-3.5 text-sm font-semibold text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="tracker-watches"><Bell className="h-4 w-4" aria-hidden="true" />Price watches{watches.length > 0 ? ` (${watches.length})` : ""}</Link>}
          </>
        )}
      </div>
      {!embedded && <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input className="h-11 pl-9" placeholder="Search items" aria-label="Search items" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select className="h-11 w-auto min-w-fit px-2" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
          <option value="saving">Biggest saving</option>
          <option value="increase">Biggest price increase</option>
          <option value="recent">Most recent</option>
          <option value="purchases">Most purchased</option>
          <option value="name">Name</option>
        </Select>
        {currencies.length > 1 && (
          <Select className="h-11 w-auto min-w-fit px-2" value={cur} onChange={(e) => setCurrency(e.target.value)} aria-label="Currency">
            {currencies.map((c) => <option key={c}>{c}</option>)}
          </Select>
        )}
      </div>}

      {!loading && !error && list.length === 0 && (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">{products.length === 0 ? "Scan a grocery receipt and its items will appear here." : "No items match."}</CardContent></Card>
      )}

      {watching && (
        <WatchSheet
          target={{ key: watching.key, name: watching.size ? `${watching.name} ${watching.size}` : watching.name, currency: watching.currency, last: (() => { const l = lastPaid(watching); return l ? { price: l.price, store: l.store } : null; })(), now: watching.stores[0] ? { price: watching.stores[0].latest.price, store: watching.stores[0].store } : null }}
          existing={watches.find((w) => w.product_key === watching.key) ?? null} count={watches.length}
          onClose={() => setWatching(null)} onSaved={() => { setWatching(null); void watchesQ.reload(); }}
        />
      )}
      <div className="space-y-3">
        {list.map((p) => (
          <ProductCard key={p.key} p={p} fmt={fmt} cur={cur} isOpen={open === p.key} onToggle={() => setOpen(open === p.key ? null : p.key)} online={online}
            onlineMatches={cur === ONLINE_CURRENCY ? onlineData?.matches[p.key] ?? null : null} verdict={verdicts.get(p.key) ?? null} community={community.get(p.key) ?? null} offers={offersBy.get(p.key) ?? []} onlineReady={cur === ONLINE_CURRENCY && !!onlineData && onlineData.enabled.length > 0 && !onlineData.setup}
            watch={watches.find((w) => w.product_key === p.key) ?? null} onWatch={() => setWatching(p)}
            onAnswerOnline={(m, same) => answerOnline(p.key, m, same)}
            onSeparate={(atomKey) => answer(p.atomKeys.filter((k) => k !== atomKey).map((k) => [atomKey, k] as [string, string]), false)} />
        ))}
      </div>

      {cur === ONLINE_CURRENCY && onlineData && !onlineData.setup && (
        <details className="rounded-2xl border bg-card px-4" data-testid="online-stores">
          <summary className="flex min-h-12 cursor-pointer items-center gap-2 text-sm font-semibold"><Globe className="h-4 w-4" aria-hidden="true" />Online stores</summary>
          <div className="pb-3">
            {STORE_IDS.map((id, i) => {
              const on = onlineData.enabled.includes(id);
              const info = onlineData.stores.find((s) => s.id === id);
              return (
                <label key={id} className={`flex min-h-14 cursor-pointer items-center gap-3 ${i ? "border-t" : ""}`}>
                  <span className="min-w-0 flex-1"><b className="block text-[15px]">{STORES[id].name}</b><span className="block text-[13px] text-muted-foreground">{STORES[id].site}{on && info?.checkedAt ? ` · ${FILE_STORES.includes(id) ? "from file" : "checked"} ${formatDate(info.checkedAt.slice(0, 10))}` : ""}</span></span>
                  <input type="checkbox" role="switch" checked={on} disabled={!online} onChange={(e) => toggleStore(id, e.target.checked)} className="h-6 w-11 shrink-0 cursor-pointer accent-primary" aria-label={`Compare with ${STORES[id].name}`} />
                </label>
              );
            })}
            <p className="border-t pt-3 text-[13px] leading-snug text-muted-foreground">Prices are read once a day from each shop&apos;s public product list. Only the names of things you bought are looked up, nothing about you is sent.</p>
          </div>
        </details>
      )}
    </div>
  );
}

function OnlineRow({ m, best, cur, ask, onAnswer, online, max }: { m: OnlineMatch; best: boolean; cur: string; ask: boolean; onAnswer: (same: boolean) => void; online: boolean; max: number }) {
  const link = shopLink(m.url);
  return (
    <div className="border-t py-2.5" data-testid="online-row" data-store={m.store}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-[15px] font-semibold"><Globe className="h-4 w-4 text-indigo-700 dark:text-indigo-300" aria-hidden="true" />{m.storeName}</span>
        <OnlineChip />
        <span className="ml-auto text-[17px] font-bold tabular-nums"><Money amount={m.price} currency={cur} /></span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-muted" aria-hidden="true"><div className={`h-2 rounded-full ${best ? "bg-emerald-600" : "bg-slate-400"}`} style={{ width: `${Math.max(8, Math.round((m.price / max) * 100))}%` }} /></div>
      <p className="mt-1.5 text-[13px] text-muted-foreground">Their name: <span className="font-medium text-foreground">{m.name}{m.size ? ` (${m.size})` : ""}</span></p>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground">
        {ask
          ? <span className="font-semibold text-amber-800 dark:text-amber-300">Similar name, not sure it is the same</span>
          : <span className="font-semibold text-emerald-800 dark:text-emerald-300">{m.confirmed ? "Same product · you confirmed" : "Same name and size"}</span>}
        {FILE_STORES.includes(m.store)
          ? <span>From file, {formatDate(m.fetchedAt.slice(0, 10))}{Date.now() - Date.parse(m.fetchedAt) > OLD_FILE_DAYS * 86400000 && <b className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[12px] font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200" data-testid="old-file">Old</b>}</span>
          : <span>Checked {formatDate(m.fetchedAt.slice(0, 10))}</span>}
        {link && <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Open in shop <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a>}
      </div>
      {ask && (
        <div className="mt-2 flex gap-2">
          <Button className="h-11" disabled={!online} onClick={() => onAnswer(true)} data-testid="online-yes">Yes, same</Button>
          <Button variant="outline" className="h-11" disabled={!online} onClick={() => onAnswer(false)} data-testid="online-no">No</Button>
        </div>
      )}
      {!m.confirmed && !ask && (
        <button type="button" disabled={!online} onClick={() => onAnswer(false)} className="mt-1 min-h-11 text-[13px] font-semibold text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Not the same product</button>
      )}
    </div>
  );
}

function StoreRow({ s, i, max, fmt, cur, unit }: { s: StoreSummary; i: number; max: number; fmt: (n: number) => string; cur: string; unit: string | null }) {
  return (
    <div className="border-t py-2.5" data-testid="price-store">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-[15px] font-semibold"><Store className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: STORE_COLORS[i % STORE_COLORS.length] }} aria-hidden="true" />{s.store}</span>
        {s.cheapest ? <Cheapest /> : s.extraPct != null && s.extra > 0 && <span className={`${chipBase} ${RED}`}>+{s.extra.toFixed(2)} · {s.extraPct}% more</span>}
        <span className="ml-auto text-[17px] font-bold tabular-nums"><Money amount={s.latest.price} currency={cur} />{unit && <span className="text-xs font-normal text-muted-foreground">/{unit}</span>}</span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-muted" aria-hidden="true"><div className={`h-2 rounded-full ${s.cheapest ? "bg-emerald-600" : "bg-slate-400"}`} style={{ width: `${Math.max(8, Math.round((s.latest.price / max) * 100))}%` }} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
        <span className={s.stale ? "font-medium text-amber-800 dark:text-amber-300" : ""}>{s.stale ? `Old price from ${formatDate(s.latest.date)}` : day(s.latest.date)}</span>
        {s.previous ? <><Change pct={s.changePct} /><span>was {fmt(s.previous.price)} on {day(s.previous.date)}</span></> : <span>· only bought once here</span>}
      </div>
    </div>
  );
}

const OFFER_LABEL: Record<Offer["source"], string> = { own: "You paid", list: "Price list", community: "Community", online: "Online" };
const OFFER_CLS: Record<Offer["source"], string> = {
  own: "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-200",
  list: "bg-teal-100 text-teal-900 dark:bg-teal-500/20 dark:text-teal-200",
  community: "bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-200",
  online: "bg-indigo-100 text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-200",
};

function ProductCard({ p, fmt, cur, isOpen, onToggle, onSeparate, online, onlineMatches, verdict, community, offers, onlineReady, onAnswerOnline, watch, onWatch }: { offers: Offer[]; watch: Watch | null; onWatch: () => void; p: Product; fmt: (n: number) => string; cur: string; isOpen: boolean; onToggle: () => void; onSeparate: (atomKey: string) => void; online: boolean; onlineMatches: OnlineMatch[] | null; verdict: OnlineVerdict | null; community: { store: string; price: number; confirmed: boolean; label: string } | null; onlineReady: boolean; onAnswerOnline: (m: OnlineMatch, same: boolean) => void }) {
  const multi = p.stores.length > 1;
  const best = p.stores[0];
  const max = Math.max(...p.stores.map((s) => s.latest.price));
  const shownPrice = multi ? best.latest.price : p.stats.last;
  const last = p.history[0];
  return (
    <div className={`overflow-hidden rounded-2xl border bg-card ${isOpen ? "shadow-sm" : ""}`} data-testid="price-product">
      <button type="button" className="flex min-h-14 w-full items-center gap-3 p-3.5 text-left sm:p-4" onClick={onToggle} aria-expanded={isOpen}>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold sm:text-lg">{p.name}{p.size && <span className="ml-1.5 font-medium text-muted-foreground">{p.size}</span>}</p>
          <p className="text-[13px] text-muted-foreground">{p.category} · {multi ? `${p.stores.length} stores · ` : `${p.stores[0].store} · `}bought {p.count}x · last {formatDate(p.lastDate)}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {p.saving ? (
              <><span className={`${chipBase} ${GREEN} max-w-full !whitespace-normal`}>{p.saving.to} saves {fmt(p.saving.amount)} ({Math.round(p.saving.pct * 10) / 10}%)</span><span className="text-[13px] text-muted-foreground">vs {p.saving.from}</span></>
            ) : multi ? (
              <span className="text-[13px] text-muted-foreground">Cheapest at {best.store}, where you bought last</span>
            ) : p.stats.previous != null ? (
              <span className="text-[13px] text-muted-foreground">Was {fmt(p.stats.previous)} on {day(p.history[1]?.date ?? p.lastDate)} · only seen at one store</span>
            ) : (
              <span className="text-[13px] text-muted-foreground">Only seen at one store</span>
            )}
          </div>
          {watch && <p className="mt-1.5" data-testid="price-watching"><span className={`${chipBase} ${watch.last_alert_price != null ? GREEN : "bg-muted text-muted-foreground"}`}>{watch.last_alert_price != null ? <BellRing className="mr-1 h-3 w-3" aria-hidden="true" /> : <Bell className="mr-1 h-3 w-3" aria-hidden="true" />}{watch.last_alert_price != null ? "Dropped" : "Watching"}</span></p>}
          {/* On a phone the store sits under the green line, so it can never run into the price on the right */}
          {multi && <p className="mt-1.5 text-[13px] text-muted-foreground sm:hidden" data-testid="price-best-store">Best price at {best.store}</p>}
          {community && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5" data-testid="community-line">
              <span className={`${chipBase} bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-200`}>Community</span><span className="text-sm font-semibold">{community.store} {fmt(community.price)}</span><span className={`text-[13px] ${community.confirmed ? "font-semibold text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`} data-testid="community-shoppers">{community.confirmed ? "✓ " : ""}{community.label}</span>
            </div>
          )}
          {onlineReady && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5" data-testid="online-line">
              {verdict?.cheaper ? (
                <><OnlineChip /><span className="text-sm font-semibold">{verdict.cheaper.storeName} {fmt(verdict.cheaper.price)}</span><span className={`${chipBase} ${GREEN}`}><ArrowDown className="h-3 w-3" aria-hidden="true" />{verdict.savingPct}%</span></>
              ) : verdict?.dearer ? (
                <span className="text-[13px] text-muted-foreground">Cheapest you paid. Online: {verdict.dearer.storeName} {fmt(verdict.dearer.price)} ({verdict.extraPct > 0 ? "+" : ""}{verdict.extraPct}%)</span>
              ) : onlineMatches?.length ? (
                <span className="text-[13px] text-muted-foreground">Possible match online, open to check</span>
              ) : (
                <span className="text-[13px] text-muted-foreground">Not found online yet</span>
              )}
            </div>
          )}
        </div>
        <div className="hidden shrink-0 sm:block"><Sparkline values={[...p.history].reverse().map((h) => h.price)} width={96} /></div>
        <div className="shrink-0 text-right">
          {multi ? <p className="text-xs text-muted-foreground">Best price</p> : onlineReady && verdict ? <p className="text-xs text-muted-foreground">you paid</p> : null}
          <p className={`text-lg font-bold tabular-nums ${multi ? "text-emerald-800 dark:text-emerald-300" : ""}`}><Money amount={shownPrice} currency={cur} />{p.unit && <span className="text-xs font-normal text-muted-foreground">/{p.unit}</span>}</p>
          <div className="mt-1">{multi ? <span className="hidden text-xs text-muted-foreground sm:inline">{best.store}</span> : <Change pct={p.changePct} />}</div>
        </div>
        {isOpen ? <ChevronUp className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
      </button>

      {isOpen && (
        <div className="border-t" data-testid="price-detail">
          <div className="px-3.5 pt-3 sm:px-4">
            <button type="button" onClick={onWatch} data-testid="price-watch-button" className="inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold hover:bg-accent">
              <Bell className="h-4 w-4" aria-hidden="true" />{watch ? `Watching. ${ruleWords(watch, fmt)}` : "Watch this price"}
            </button>
          </div>
          <div className="grid gap-x-8 gap-y-4 px-3.5 pb-4 pt-3 sm:px-4 md:grid-cols-2">
            <div className="min-w-0">
              {offers.some((o) => o.source !== "own") && (
                <div className="mb-4" data-testid="where-cheapest">
                  <p className={`${heading} mb-1`}>Where it&apos;s cheapest · {new Set(offers.map((o) => o.store.toLowerCase())).size} shops</p>
                  {offers.map((o) => (
                    <div key={`${o.store}|${o.source}`} className="flex items-center justify-between gap-3 border-t py-2.5 first:border-t-0" data-testid="where-cheapest-row">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold">{o.store}{o.best && <span className={`${chipBase} ${GREEN} ml-2`}>Cheapest</span>}</p>
                        <p className="text-[13px] text-muted-foreground"><span className={`${chipBase} ${OFFER_CLS[o.source]} mr-1.5`}>{OFFER_LABEL[o.source]}</span>{o.source === "own" ? formatDate(o.note.replace(/^[^,]*, /, "")) : o.note}</p>
                      </div>
                      <span className="shrink-0 text-base font-bold tabular-nums"><Money amount={o.price} currency={cur} />{p.unit && <span className="text-xs font-normal text-muted-foreground">/{p.unit}</span>}</span>
                    </div>
                  ))}
                </div>
              )}
              {onlineReady && onlineMatches && onlineMatches.length > 0 && (
                <div className="mb-4" data-testid="online-block">
                  <p className={`${heading} mb-1`}>Online prices today</p>
                  {(() => { const mx = Math.max(...onlineMatches.map((m) => m.price), p.stores[0].latest.price); return onlineMatches.map((m) => (
                    <OnlineRow key={m.store} m={m} best={m.status === "same" && verdict?.cheaper?.store === m.store} cur={cur} ask={m.status === "ask"} online={online} max={mx} onAnswer={(same) => onAnswerOnline(m, same)} />
                  )); })()}
                  {verdict?.cheaper && (
                    <p className="mt-2 flex items-start gap-2 rounded-xl bg-indigo-100 p-3 text-[15px] leading-snug text-indigo-950 dark:bg-indigo-500/20 dark:text-indigo-100" data-testid="online-saving">
                      <Tag className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span><b>Cheaper online at {verdict.cheaper.storeName}.</b> {fmt(verdict.cheaper.price)} is <b>{fmt(verdict.savingAmount)} less</b> ({verdict.savingPct}%) than the best price you paid ({p.stores[0].store}, {fmt(p.stores[0].latest.price)}).</span>
                    </p>
                  )}
                  <p className="mt-2 flex items-start gap-2 text-[13px] leading-snug text-muted-foreground"><Globe className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />Online prices are shown for comparison only. They are never added to what you spent. Shelf prices and delivery fees can differ.</p>
                </div>
              )}
              <p className={`${heading} mb-1 flex flex-wrap items-center gap-2`}>{onlineReady && onlineMatches && onlineMatches.length > 0 ? "What you paid" : multi ? "Latest price by store" : "Price at this store"}{p.unit && <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-bold normal-case tracking-normal text-teal-900 dark:bg-teal-500/20 dark:text-teal-200" data-testid="price-by-weight">Price per {p.unit}</span>}</p>
              {p.stores.map((s, i) => <StoreRow key={s.store} s={s} i={i} max={max} fmt={fmt} cur={cur} unit={p.unit} />)}
              {p.saving && (
                <p className="mt-2 flex items-start gap-2 rounded-xl bg-emerald-100 p-3 text-[15px] leading-snug text-emerald-950 dark:bg-emerald-500/20 dark:text-emerald-100" data-testid="price-saving">
                  <Tag className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span><b>{p.saving.to} is cheaper.</b> Buy there and save <b><Money amount={p.saving.amount} currency={cur} /></b> each ({Math.round(p.saving.pct * 10) / 10}%).</span>
                </p>
              )}
              {!p.saving && multi && <p className="mt-2 rounded-xl bg-muted p-3 text-[15px]">You bought it at the cheapest store last time.</p>}
            </div>
            <div className="min-w-0">
              <p className={`${heading} mb-1`}>Price over time</p>
              {p.history.length > 1 ? (
                <>
                  <PriceChart history={p.history} stores={p.stores.map((s) => s.store)} />
                  {multi && (
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                      {p.stores.map((s, i) => <span key={s.store} className="flex items-center gap-1.5"><span className="h-[3px] w-3 rounded" style={{ background: STORE_COLORS[i % STORE_COLORS.length] }} aria-hidden="true" />{s.store}</span>)}
                    </div>
                  )}
                </>
              ) : <p className="text-sm text-muted-foreground">Buy it again and the price history shows here.</p>}
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-xs text-muted-foreground">Average</dt><dd className="font-medium"><Money amount={p.stats.avg} currency={cur} />{p.unit && <span className="text-xs font-normal text-muted-foreground">/{p.unit}</span>}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Lowest</dt><dd className="font-medium text-emerald-800 dark:text-emerald-300"><Money amount={p.stats.min} currency={cur} />{p.unit && <span className="text-xs font-normal text-muted-foreground">/{p.unit}</span>}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Highest</dt><dd className="font-medium text-red-800 dark:text-red-300"><Money amount={p.stats.max} currency={cur} />{p.unit && <span className="text-xs font-normal text-muted-foreground">/{p.unit}</span>}</dd></div>
              </dl>
            </div>
          </div>

          <div className="border-t px-3.5 pb-1 pt-3 sm:px-4">
            <p className={heading}>Every purchase <span className="font-normal normal-case tracking-normal">(change is against the previous price at that store)</span></p>
            {p.history.slice(0, 12).map((h, i) => (
              <div key={i} className="flex items-center gap-3 border-t py-2 text-sm first:mt-1">
                <span className="w-14 shrink-0 text-muted-foreground">{day(h.date)}</span>
                <span className="min-w-0 flex-1"><span className="block font-semibold">{h.store}</span><span className="block truncate text-xs text-muted-foreground">{h.name}</span>{h.unit && <span className="block text-xs text-muted-foreground" data-testid="price-weighed-line">{h.qty} {h.unit} at {fmt(h.price)} / {h.unit}</span>}</span>
                {h.unit
                  ? <span className="text-right"><span className="block text-[11px] text-muted-foreground">You paid</span><span className="block font-semibold tabular-nums"><Money amount={h.paid} currency={cur} /></span></span>
                  : <span className="font-semibold tabular-nums"><Money amount={h.price} currency={cur} /></span>}
                <span className="flex w-16 justify-end"><Change pct={h.changePct} /></span>
              </div>
            ))}
            {last && p.history.length > 12 && <p className="py-2 text-xs text-muted-foreground">Showing the latest 12 of {p.history.length}.</p>}
          </div>

          {p.names.length > 1 && (
            <div className="border-t px-3.5 py-2.5 sm:px-4" data-testid="price-matched">
              <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Link2 className="h-4 w-4 shrink-0" aria-hidden="true" />Combined from these receipt names (the same size). Not right? Separate one.</p>
              <ul className="mt-1">
                {p.names.map((n) => (
                  <li key={n.atomKey} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium">{n.name}</span>
                    <button type="button" disabled={!online} onClick={() => onSeparate(n.atomKey)} className="min-h-11 shrink-0 px-2 text-[13px] font-semibold text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Not the same product</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
