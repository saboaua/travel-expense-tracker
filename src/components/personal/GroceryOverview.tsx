"use client";

import { TileButton } from "@/components/ui/TileButton";
import { EmptyState } from "@/components/ui/empty-state";
import { PaidFilter, NO_FILTER, applyPaidFilter } from "@/components/personal/PaidFilter";
import { CardsThisMonth } from "@/components/personal/CardsThisMonth";
import { BackLink } from "@/components/ui/page-header";
import { Money } from "@/components/ui/money";
import { Select } from "@/components/ui/select";
import { Alert } from "@/components/ui/alert";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChevronLeft, ChevronRight, Users, Globe, CloudOff, Plus, TrendingUp, ShoppingCart, ShoppingBag } from "lucide-react";
import { Bars } from "@/components/personal/Bars";
import { categoryTotals, monthlyTotals, monthOf, percentChange, topItems, type ReceiptLite } from "@/lib/personal/grocery";
import { fetchMonthItems, fetchOverview, monthItemsKey, monthItemsLoaded, overviewItemsWithWaiting, overviewKey, type Overview } from "@/lib/offline-grocery";
import { browserKv, loadWithCache } from "@/lib/offline-store";
import { createClient } from "@/lib/supabase/client";
import type { ItemLite } from "@/lib/personal/grocery";
import { isTotalOnly } from "@/lib/personal/quick-targets";
import { useCachedQuery } from "@/lib/use-cached-query";
import { useOutbox } from "@/lib/use-outbox";
import { applyRows, deleteRow, isRowSave, makeRowApi, waitingRowIds } from "@/lib/row-outbox";
import { SwipeRow } from "@/components/ui/swipe-row";
import { useConfirm } from "@/components/ui/confirm";
import { browserOutbox } from "@/lib/outbox";
import { OfflineNotice } from "@/components/OfflineNotice";
import { isSpending } from "@/lib/personal/price-notes";
import { formatDate, todayISO } from "@/lib/utils";
import { useReceiptTypes } from "@/lib/use-receipt-types";
import { TypeIcon } from "@/components/receipt-types/TypeIcon";
import { TypeActions } from "@/components/receipt-types/TypeActions";
import { PaidTag, StoreTile } from "@/components/personal/PaidIcon";
import { typeQuickSpends, type TypeSpend } from "@/lib/personal/type-quick";
import type { Filter, PaidWith } from "@/lib/paid-with";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { ALL_CURRENCIES, convertToLocal, type Converted } from "@/lib/personal/all-currencies";
import { BASE_CURRENCY } from "@/lib/personal/dashboard";
import { useCurrencies } from "@/lib/use-currencies";

type Receipt = ReceiptLite & { store: string; prices_only?: boolean | null; paid_with?: PaidWith | null };

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
function shift(m: string, delta: number) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function ReceiptRow({ id, unsent, base, store, onDelete, children }: { id: string; unsent: boolean; base: string; store: string; onDelete: (id: string) => void; children: React.ReactNode }) {
  if (unsent) return <div className="flex min-h-16 items-center rounded-xl border p-3">{children}</div>;
  return (
    <SwipeRow editHref={`${base}/${id}/edit`} label={`the ${store} receipt`} onDelete={() => onDelete(id)}>
      <Link href={`${base}/${id}`} className="press flex min-h-16 items-center rounded-xl border p-3 transition-colors hover:bg-accent">{children}</Link>
    </SwipeRow>
  );
}

export function GroceryOverview({ area = "groceries", typeId }: { area?: "groceries" | "shopping"; typeId?: string }) {
  const typed = !!typeId;
  const shopping = area === "shopping" || typed; // a receipt type page reads like Shopping: no grocery price tools
  const { types, reload: reloadTypes } = useReceiptTypes();
  const rtype = typed ? types.find((t) => t.id === typeId) ?? null : null;
  const base = typed ? `/personal/types/${typeId}` : shopping ? "/personal/shopping" : "/personal/groceries";
  const today = todayISO();
  const { data, loading, error, savedAt, userId, reload } = useCachedQuery<Overview>((uid) => overviewKey(uid), (sb) => fetchOverview(sb, today), []);
  const { items: pending } = useOutbox(userId);
  const confirm = useConfirm();
  const rateTable = useCurrencies();
  const [removeError, setRemoveError] = useState<string | null>(null);
  /** Swipe, Delete: asks first, then deletes like the receipt page does (and waits for a connection when there is none) */
  const removeReceipt = async (rid: string) => {
    const row = (data?.receipts ?? []).find((x) => x.id === rid) as { store: string; receipt_path?: string | null } | undefined;
    if (!row || !(await confirm({ title: "Delete receipt?", message: `Delete the ${row.store} receipt and its items?`, destructive: true }))) return;
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in again to delete.");
      await deleteRow({ api: makeRowApi(supabase), store: browserOutbox, userId: session.user.id, table: "grocery_receipts", id: rid, bucket: "receipts", paths: [row.receipt_path], waiting: pending.find((i) => i.id === rid) ?? null, label: row.store, summary: "Grocery receipt · delete" });
      setRemoveError(null);
      await reload();
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : "Could not delete.");
    }
  };
  // Quick spends tagged with this type's name (a food truck on the Food page) belong here too
  const [spends, setSpends] = useState<TypeSpend[]>([]);
  useEffect(() => {
    if (!typed || !userId) return;
    let live = true;
    createClient().from("personal_spends").select("id, merchant, amount, currency, amount_usd, category, expense_date").order("expense_date", { ascending: false }).limit(1000)
      .then(({ data: rows, error: e }) => { if (live && !e && rows) setSpends(rows as TypeSpend[]); });
    return () => { live = false; };
  }, [typed, userId]);
  const [picked, setPicked] = useState<string | null>(null);
  const [month, setMonth] = useState(monthOf(today));
  const [monthSet, setMonthSet] = useState(false);

  const allReceipts = useMemo(
    () => (applyRows(data?.receipts ?? [], pending, "grocery_receipts").map((r) => ({ ...r, total: Number(r.total) })) as (Receipt & { area?: string | null })[])
      .filter((r) => typed ? r.area === "other" && (r as { type_id?: string | null }).type_id === typeId : r.area !== "other" && (r.area === "shopping") === shopping),
    [data, pending, shopping, typed, typeId]
  );
  const inArea = useMemo(() => new Set(allReceipts.map((r) => r.id)), [allReceipts]);
  // Receipts kept only for their prices are listed, but never counted in the totals, categories or top items
  const currencyRates = useMemo(() => Object.fromEntries(rateTable.filter((c) => c.usd_rate && c.usd_rate > 0).map((c) => [c.code.toUpperCase(), Number(c.usd_rate)])), [rateTable]);
  // The overview brings the lines of this month and the one before; an older month loads its lines when it is opened
  const [older, setOlder] = useState<Record<string, ItemLite[]>>({});
  const [olderFailed, setOlderFailed] = useState<string | null>(null);
  const itemsReady = !data || monthItemsLoaded(data.itemsFrom, month, Object.keys(older));
  useEffect(() => {
    if (itemsReady || !userId) return;
    let live = true;
    loadWithCache<ItemLite[]>(browserKv, monthItemsKey(userId, month), () => fetchMonthItems(createClient(), month))
      .then((r) => { if (!live) return; if (r.ok) setOlder((o) => ({ ...o, [month]: r.data })); else setOlderFailed(month); })
      .catch(() => { if (live) setOlderFailed(month); });
    return () => { live = false; };
  }, [itemsReady, userId, month]);
  const rawItems = useMemo(() => overviewItemsWithWaiting([...(data?.items ?? []), ...Object.values(older).flat()], pending).filter((x) => inArea.has(x.receipt_id)), [data, older, pending, inArea]);
  const withItems = useMemo(() => new Set(rawItems.map((x) => x.receipt_id)), [rawItems]);
  const waitingReceipts = useMemo(() => waitingRowIds(pending, "grocery_receipts"), [pending]);
  // A receipt that has not reached the server has no page of its own yet
  const unsent = useMemo(() => new Set(pending.filter((i) => isRowSave(i) && i.table === "grocery_receipts" && i.isNew).map((i) => i.id)), [pending]);
  // Start on the month of the latest receipt, and on the most used currency
  const spendingRaw = useMemo(() => allReceipts.filter(isSpending), [allReceipts]);
  const mostUsed = useMemo(() => {
    const counts = new Map<string, number>();
    spendingRaw.forEach((x) => counts.set(x.currency, (counts.get(x.currency) || 0) + 1));
    return [...counts.entries()].sort((p, q) => q[1] - p[1])[0]?.[0] ?? null;
  }, [spendingRaw]);
  // Opens on All: every receipt of the month added up in the local currency. Pick one currency to see just those.
  const currency = picked ?? (mostUsed ? ALL_CURRENCIES : null);
  const setCurrency = setPicked;
  useEffect(() => {
    if (monthSet || !data?.receipts.length) return;
    setMonth(monthOf(data.receipts[0].purchase_date));
    setMonthSet(true);
  }, [data, monthSet]);

  const currencies = useMemo(() => [...new Set(allReceipts.map((r) => r.currency))], [allReceipts]);
  const cur = currency || "USD";
  // "All" adds every receipt up in the local currency; one currency shows its own receipts as they were paid
  const everything = cur === ALL_CURRENCIES;
  const calc = cur === ALL_CURRENCIES ? BASE_CURRENCY : cur;
  const local = useMemo(() => convertToLocal(allReceipts, rawItems, currencyRates), [allReceipts, rawItems, currencyRates]);
  const scope = everything ? local.receipts : allReceipts;
  // Receipts kept only for their prices are listed, but never counted in the totals, categories or top items
  const receipts = useMemo(() => scope.filter(isSpending), [scope]);
  const items = everything ? local.items : rawItems;
  const totals = useMemo(() => monthlyTotals(receipts, calc), [receipts, calc]);
  const thisMonth = totals.find((t) => t.month === month);
  const prevMonth = totals.find((t) => t.month === shift(month, -1));
  const change = thisMonth && prevMonth ? percentChange(thisMonth.total, prevMonth.total) : null;

  const quick = useMemo(() => (typed && rtype ? typeQuickSpends(spends, rtype.name, month, calc === "USD" ? "USD" : "AWG") : { rows: [], total: 0, skipped: 0 }), [typed, rtype, spends, month, calc]);
  const anyQuick = typed && !!rtype && spends.some((x) => typeQuickSpends([x], rtype.name, x.expense_date.slice(0, 7), "AWG").rows.length > 0);
  const cats = useMemo(() => categoryTotals(receipts, items, month, calc), [receipts, items, month, calc]);
  const itemised = cats.reduce((s, c) => s + c.total, 0);
  const unitemised = thisMonth ? Math.round((thisMonth.total - itemised) * 100) / 100 : 0;
  const catRows = [...cats.map((c) => ({ label: c.category, value: c.total })), ...(quick.total > 0 ? [{ label: "Quick spend (no receipt)", value: quick.total }] : []), ...(itemsReady && unitemised > 0.01 ? [{ label: "Tax / not itemised", value: unitemised }] : [])];
  const top = useMemo(() => topItems(receipts, items, month, calc), [receipts, items, month, calc]);
  const monthReceipts = scope.filter((r) => (everything || r.currency === cur) && monthOf(r.purchase_date) === month);
  /** What a receipt was paid in: its own currency, even when the page adds everything up in the local one */
  const paidIn = (r: Receipt) => (everything ? (r as Converted<Receipt>).original : { total: r.total, currency: r.currency });
  const [paidFilter, setPaidFilter] = useState<Filter>(NO_FILTER);
  const shownReceipts = applyPaidFilter(monthReceipts, paidFilter);
  const trend = totals.slice(-6).map((t) => ({ label: monthLabel(t.month).split(" ")[0], value: t.total }));

  return (
    <div className={`${PAGE_WIDTH.wide} space-y-6 p-4 pb-28 md:p-8`}>
      <BackLink href="/personal">Personal</BackLink>

      <div className="space-y-4 border-b pb-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold md:text-3xl">{rtype && <TypeIcon icon={rtype.icon} color={rtype.color} className="h-10 w-10" />}{!typed && (shopping ? <TileButton id="shopping" icon={ShoppingBag} tone="projects" /> : <TileButton id="groceries" icon={ShoppingCart} tone="groceries" />)}{typed ? rtype?.name ?? "Receipts" : shopping ? "Shopping" : "Groceries"}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{typed ? "Your receipts of this type, month by month" : shopping ? "Clothes, electronics, home and other stores" : "Monthly spending, categories and item price changes"}</p>
          </div>
          <Link href={`${base}/new`} className="block max-md:hidden md:shrink-0"><Button className="h-12 w-full gap-2 rounded-2xl text-base shadow-md shadow-primary/30 md:h-11 md:w-auto md:px-8"><Plus className="h-5 w-5" /> {typed ? "Scan receipt" : shopping ? "Scan shopping receipt" : "Scan receipt"}</Button></Link>
        </div>
        {rtype && <TypeActions type={rtype} all={types} onChanged={reloadTypes} />}
        {!shopping && (
          <Link href="/personal/groceries/prices" data-testid="prices-link" className="flex min-h-14 items-center gap-3 rounded-2xl border bg-card p-3 shadow-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300"><TrendingUp className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1"><b className="block text-sm">Prices</b><span className="block text-xs text-muted-foreground">Search any item, see what you buy and your best store</span></span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        )}
        {!shopping && (
          <Link href="/personal/household" data-testid="household-link" className="flex min-h-14 items-center gap-3 rounded-2xl border bg-card p-3 shadow-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"><Users className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0"><b className="block text-sm">Household</b><span className="block text-xs text-muted-foreground">One shopping list and the spending you share</span></span>
          </Link>
        )}
      </div>

      {!shopping && (
        <Link href="/personal/shopping" data-testid="to-shopping" className="flex items-center gap-3 rounded-2xl border bg-card p-3 text-sm shadow-sm transition-colors hover:bg-muted/50">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"><ShoppingBag className="h-5 w-5" aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">Looking for clothes, electronics or home items? They are in <strong>Shopping</strong>.</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      )}
      {shopping && !typed && (
        <Link href="/personal/shopping/online" data-testid="to-online" className="flex items-center gap-3 rounded-2xl border bg-card p-3 text-sm shadow-sm transition-colors hover:bg-muted/50">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"><Globe className="h-5 w-5" aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">Bought on Amazon, AliExpress or eBay? See <strong>Online shopping</strong>.</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      )}
      <OfflineNotice savedAt={savedAt} writable />
      {error && <Alert>{error}</Alert>}

      {!loading && !error && allReceipts.length === 0 && !anyQuick && (
        <EmptyState icon={shopping ? ShoppingBag : ShoppingCart} tone={shopping ? "shopping" : "groceries"} title={typed ? "No receipts of this type yet" : shopping ? "No shopping receipts yet" : "No grocery receipts yet"}
          action={<Link href={`${base}/new`}><Button className="h-11 px-5"><Plus className="mr-2 h-4 w-4" /> {typed ? "Scan your first receipt" : shopping ? "Scan your first shopping receipt" : "Scan your first receipt"}</Button></Link>}>
          Scan a receipt and it shows up here.
        </EmptyState>
      )}

      {(allReceipts.length > 0 || anyQuick) && (
        <div className="space-y-6 lg:grid lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
          <div className="min-w-0 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" onClick={() => setMonth(shift(month, -1))} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Button>
              <span className="min-w-[10rem] text-center text-sm font-semibold">{monthLabel(month)}</span>
              <Button variant="outline" size="icon" onClick={() => setMonth(shift(month, 1))} disabled={month >= monthOf(todayISO())} aria-label="Next month"><ChevronRight className="h-4 w-4" /></Button>
            </div>
            {(currencies.length > 1 || currencies.some((c) => c !== BASE_CURRENCY)) && (
              <Select className="w-auto min-w-fit px-2" value={cur} onChange={(e) => setCurrency(e.target.value)} aria-label="Currency" data-testid="currency-pick">
                <option value={ALL_CURRENCIES}>All ({BASE_CURRENCY})</option>
                {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            )}
          </div>

          <Card data-testid="month-summary">
            <CardContent className="p-5">
              <p className="text-sm text-muted-foreground">Spent this month</p>
              <p className="mt-1 text-3xl font-bold md:text-4xl"><Money amount={Math.round(((thisMonth?.total || 0) + quick.total) * 100) / 100} currency={calc} /></p>
              {quick.rows.length > 0 && <p className="mt-1 text-xs text-muted-foreground" data-testid="quick-note">Includes <Money amount={quick.total} currency={calc} /> from {quick.rows.length} quick spend{quick.rows.length !== 1 ? "s" : ""} with no receipt.</p>}
              {everything && <p className="mt-1 text-xs text-muted-foreground" data-testid="all-note">Every receipt this month, converted to {BASE_CURRENCY}{local.skipped > 0 ? `. ${local.skipped} receipt${local.skipped !== 1 ? "s" : ""} in a currency with no rate ${local.skipped !== 1 ? "are" : "is"} left out` : ""}.</p>}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-muted px-2.5 py-1 font-semibold text-muted-foreground">{thisMonth?.count || 0} receipt{(thisMonth?.count || 0) !== 1 ? "s" : ""}</span>
                {thisMonth && <span className="rounded-full bg-muted px-2.5 py-1 font-semibold text-muted-foreground">Average <Money amount={thisMonth.total / thisMonth.count} currency={calc} /> {shopping ? "per receipt" : "per shop"}</span>}
                {change != null && <span className={`rounded-full border px-2.5 py-1 font-bold ${change > 0 ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300" : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"}`}>{change > 0 ? `${change}% more` : change < 0 ? `${Math.abs(change)}% less` : "Same"} than last month</span>}
                {change == null && <span className="text-muted-foreground">No data last month</span>}
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-1">
            <Card><CardHeader><CardTitle className="text-base">{shopping ? "By category" : "Spending by category"}</CardTitle></CardHeader><CardContent>{itemsReady ? <Bars rows={catRows} currency={calc} /> : <p className="text-sm text-muted-foreground" data-testid="items-loading" role="status">{olderFailed === month ? "This month's lines are not saved on this phone. Connect to see them." : "Loading this month's lines…"}</p>}</CardContent></Card>
            <Card><CardHeader><CardTitle className="text-base">Last months</CardTitle></CardHeader><CardContent><Bars rows={trend} currency={calc} /></CardContent></Card>
          </div>

          {itemsReady && top.length > 0 && (
            <Card><CardHeader><CardTitle className="text-base">Where the money went (top items)</CardTitle></CardHeader><CardContent><Bars rows={top.map((t) => ({ label: `${t.name} (${t.count}x)`, value: t.total }))} currency={calc} /></CardContent></Card>
          )}

          </div>
          <div className="min-w-0 space-y-6">
          <CardsThisMonth receipts={monthReceipts} month={month} currency={calc} label={typed ? rtype?.name ?? "Receipts" : shopping ? "Shopping" : "Groceries"} withSubs={shopping} />
          <Card>
            <CardHeader><CardTitle className="text-base">Receipts in {monthLabel(month)}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {removeError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">{removeError}</p>}
              <PaidFilter all={monthReceipts} shown={shownReceipts} filter={paidFilter} onChange={setPaidFilter} />
              {monthReceipts.length === 0 ? <p className="text-sm text-muted-foreground">No receipts this month.</p> : shownReceipts.length === 0 ? <p className="text-sm text-muted-foreground">No receipts for this choice.</p> : shownReceipts.map((r) => (
                <ReceiptRow key={r.id} id={r.id} base={base} store={r.store} unsent={unsent.has(r.id)} onDelete={removeReceipt}>
                  <StoreTile />
                  <div className="min-w-0 flex-1"><p className="font-medium">{r.store}</p><p className="text-xs text-muted-foreground">{formatDate(r.purchase_date)}{itemsReady && isTotalOnly(r, withItems) && <span className="ml-1.5 inline-flex items-center whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold leading-none text-muted-foreground" data-testid="total-only-tag">Total only</span>}{r.prices_only && <span className="ml-1.5 inline-flex items-center whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold leading-none text-muted-foreground" data-testid="prices-only-tag">Prices only</span>}{waitingReceipts.has(r.id) && <span className="ml-1 inline-flex items-center gap-0.5 text-amber-600"><CloudOff className="inline h-3 w-3" aria-hidden="true" /> Waiting to sync</span>}</p></div>
                  <div className="flex shrink-0 flex-col items-end pl-3"><p className={`whitespace-nowrap font-semibold ${r.prices_only ? "text-muted-foreground" : ""}`}><Money amount={paidIn(r).total} currency={paidIn(r).currency} /></p>{everything && paidIn(r).currency !== BASE_CURRENCY && <p className="whitespace-nowrap text-xs text-muted-foreground">≈ <Money amount={r.total} currency={BASE_CURRENCY} /></p>}<PaidTag paid={r.paid_with} /></div>
                </ReceiptRow>
              ))}
            </CardContent>
          </Card>
          {quick.rows.length > 0 && (
            <Card data-testid="type-quick">
              <CardHeader><CardTitle className="text-base">Quick spends in {monthLabel(month)}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {quick.rows.map((x) => (
                  <Link key={x.id} href="/personal/spend" className="flex items-center gap-3 rounded-xl border p-3 transition-colors hover:bg-muted/50">
                    <div className="min-w-0 flex-1"><p className="font-medium">{x.merchant || x.category}</p><p className="text-xs text-muted-foreground">{formatDate(x.expense_date)} · No receipt</p></div>
                    <p className="shrink-0 whitespace-nowrap font-semibold"><Money amount={Number(x.amount)} currency={x.currency} /></p>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
          </div>
        </div>
      )}
    </div>
  );
}
