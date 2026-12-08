"use client";

import { HouseholdMark } from "@/components/personal/HouseholdMark";
import { useConfirm } from "@/components/ui/confirm";
import { Money } from "@/components/ui/money";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button, buttonVariants } from "@/components/ui/button";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/icon-tile";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { CloudOff, Image as ImageIcon, ListChecks, MapPin, Pencil, PieChart, Receipt, Trash2 } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/utils";
import { fetchReceiptBundle, itemsWithWaiting, receiptKey, type ReceiptBundle } from "@/lib/offline-grocery";
import { effectiveUnit } from "@/lib/personal/grocery";
import { useCachedQuery } from "@/lib/use-cached-query";
import { useOutbox } from "@/lib/use-outbox";
import { applyRows, deleteRow, makeRowApi } from "@/lib/row-outbox";
import { browserBlobs } from "@/lib/offline-store";
import { browserOutbox } from "@/lib/outbox";
import { useTripChoices } from "@/components/personal/TripPicker";
import { normPaid, paidLabel } from "@/lib/paid-with";
import { countryName } from "@/lib/scan-destination";
import { normCountry } from "@/lib/country";
import { arrivesText, asSite, daysUntil, siteLabel } from "@/lib/personal/online-orders";
import { OfflineNotice } from "@/components/OfflineNotice";
import { shoppingSet, splitReceipt } from "@/lib/personal/item-categories";
import { useReceiptTypes } from "@/lib/use-receipt-types";
import { fetchShoppingNames } from "@/lib/personal/item-rules";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

export function GroceryReceiptDetail({ id }: { id: string }) {
  const tripChoices = useTripChoices();
  const router = useRouter();
  const { data: bundle, loading, error: loadError, savedAt, userId } = useCachedQuery<ReceiptBundle>((uid) => receiptKey(uid, id), (sb) => fetchReceiptBundle(sb, id), [id]);
  const { items: pending } = useOutbox(userId);
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shop, setShop] = useState<Set<string>>(() => shoppingSet());
  useEffect(() => { fetchShoppingNames(createClient()).then(setShop); }, []);
  const { types } = useReceiptTypes();
  const ownMap = useMemo(() => new Map(types.map((t) => [t.name.toLowerCase(), t.name] as const)), [types]);
  const receipt = useMemo(() => (bundle ? applyRows([bundle.receipt], pending, "grocery_receipts").map((r) => ({ ...r, total: Number(r.total) }))[0] ?? null : null), [bundle, pending]);
  const items = useMemo(() => itemsWithWaiting(id, bundle?.items ?? [], pending).map((x) => ({ ...x, quantity: Number(x.quantity), unit_price: Number(x.unit_price), line_total: Number(x.line_total) })), [bundle, pending, id]);
  const waiting = pending.some((i) => i.id === id);
  const path = receipt?.receipt_path ?? null;

  useEffect(() => {
    if (!path) { setImage(null); return; }
    let made: string | null = null;
    let live = true;
    (async () => {
      const kept = await browserBlobs.get(`receipts/${path}`).catch(() => null);
      if (kept) { made = URL.createObjectURL(kept); if (live) setImage(made); return; }
      if (!navigator.onLine) return;
      const { data } = await createClient().storage.from("receipts").createSignedUrl(path, 3600);
      if (live && data?.signedUrl) setImage(data.signedUrl);
    })();
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [path]);

  const confirm = useConfirm();
  const remove = async () => {
    if (!receipt || !(await confirm({ title: "Delete receipt?", message: `Delete the ${receipt.store} receipt and its ${items.length} items?`, destructive: true }))) return;
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in again to delete.");
      await deleteRow({
        api: makeRowApi(supabase), store: browserOutbox, userId: session.user.id, table: "grocery_receipts", id, bucket: "receipts", paths: [bundle?.receipt.receipt_path],
        waiting: pending.find((i) => i.id === id) ?? null, label: receipt.store, summary: "Grocery receipt · delete",
      });
    } catch (err) {
      return setError(err instanceof Error ? err.message : "Could not delete.");
    }
    router.push(base);
    router.refresh();
  };

  const base = receipt?.area === "shopping" ? "/personal/shopping" : receipt?.area === "other" && receipt.type_id ? `/personal/types/${receipt.type_id}` : "/personal/groceries";
  if (error || (loadError && !receipt)) return <div className="p-8 text-sm text-red-600">{error || loadError}</div>;
  if (loading || !receipt) return <div className="p-8 text-sm text-muted-foreground">Loading…</div>;
  const fmt = (n: number) => formatCurrency(n, receipt.currency);
  const itemsSum = items.reduce((s, i) => s + i.line_total, 0);

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-6 p-4 pb-28 md:p-8`}>
      <BackLink href={base}>{base.endsWith("shopping") ? "Shopping" : "Groceries"}</BackLink>
      <OfflineNotice savedAt={savedAt} writable />
      {waiting && <p className="flex items-center gap-1 text-xs font-medium text-amber-600"><CloudOff className="h-3.5 w-3.5" aria-hidden="true" /> Waiting to sync</p>}
      <PageHeader plain icon={<IconTile tone={receipt.area === "shopping" ? "shopping" : "groceries"} className="h-11 w-11"><Receipt className="h-[22px] w-[22px]" /></IconTile>} title={receipt.store} description={formatDate(receipt.purchase_date)}
        actions={<><Link href={`${base}/${id}/edit`} aria-label="Edit" className={buttonVariants({ variant: "outline", size: "icon" })}><Pencil className="h-4 w-4" aria-hidden="true" /></Link>
          <Button variant="outline" size="icon" className="text-red-600" onClick={remove} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button></>} />
      <Card className="rounded-2xl p-4">
        <div>
          {receipt.needs_check && <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900" data-testid="needs-check">Read from an order email. Check the items and the total, then press Save in Edit.</p>}
          {asSite(receipt.online_site) && <p className="mt-1 text-xs text-muted-foreground" data-testid="online-detail">Bought online · {siteLabel(receipt.online_site)}{receipt.arrives_on ? ` · arrives ${formatDate(receipt.arrives_on)}${daysUntil(receipt.arrives_on, new Date().toLocaleDateString("en-CA")) >= 0 ? ` (${arrivesText(daysUntil(receipt.arrives_on, new Date().toLocaleDateString("en-CA"))).toLowerCase()})` : ""}` : ""}</p>}
          {normCountry(receipt.country) && <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground" data-testid="bought-in-detail"><MapPin className="h-3 w-3" aria-hidden="true" />Bought in {countryName(normCountry(receipt.country)!) ?? receipt.country}</p>}
          {(receipt.paid_with || receipt.trip_ref) && (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold" data-testid="paid-detail">
              {receipt.paid_with && <span className="rounded-full bg-muted px-2.5 py-1">{paidLabel(normPaid(receipt.paid_with))}</span>}
              {receipt.trip_ref && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1"><MapPin className="h-3 w-3" aria-hidden="true" />{tripChoices.find((t) => t.ref === receipt.trip_ref)?.label ?? "Trip"}</span>}
            </p>
          )}
          <p className={`mt-2 text-3xl font-bold ${receipt.prices_only ? "text-muted-foreground" : ""}`}><Money amount={receipt.total} currency={receipt.currency} /></p>
          {receipt.prices_only && <p className="mt-1 text-xs text-muted-foreground" data-testid="prices-only-detail"><span className="mr-1.5 rounded-full bg-muted px-2 py-0.5 font-semibold">Prices only</span>Kept for its prices. Not counted in your spending.</p>}
          {items.length === 0 && !receipt.prices_only && <p className="mt-1 text-xs text-muted-foreground" data-testid="total-only-detail"><span className="mr-1.5 rounded-full bg-muted px-2 py-0.5 font-semibold">Total only</span>A store and a total, no items. It counts in your budget and never goes to community prices.</p>}
          {items.length > 0 && Math.abs(receipt.total - itemsSum) > 0.05 && (
            <p className="text-xs text-muted-foreground">Items add up to {fmt(itemsSum)}; the difference is tax, discounts or items not listed.</p>
          )}
        </div>
      </Card>

      {!receipt.prices_only && <HouseholdMark receiptId={id} />}

      {items.length > 0 && (() => {
        const sp = splitReceipt(items, shop, ownMap);
        // a receipt that is all groceries needs no split
        if (sp.shopping === 0 && sp.needs === 0 && sp.own.length === 0) return null;
        return (
          <SetupCard icon={PieChart} title="Where this receipt goes" help="Groceries, shopping and your own types" data-testid="receipt-split" bodyClassName="space-y-1.5 text-sm">
            <>
              <div className="flex justify-between"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-green-600" />Groceries</span><b><Money amount={sp.groceries} currency={receipt.currency} /></b></div>
              {sp.own.map(([name, v]) => <div key={name} className="flex justify-between" data-testid="split-own"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: types.find((t) => t.name === name)?.color ?? "#475569" }} />{name}</span><b><Money amount={v} currency={receipt.currency} /></b></div>)}
              {sp.shopping > 0 && <div className="flex justify-between"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-fuchsia-600" />Shopping</span><b><Money amount={sp.shopping} currency={receipt.currency} /></b></div>}
              {sp.needs > 0 && <div className="flex justify-between text-amber-800 dark:text-amber-200" data-testid="split-needs"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />Needs a category</span><b><Money amount={sp.needs} currency={receipt.currency} /></b></div>}
              {sp.needs > 0 && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                  {sp.needsCount === 1 ? "1 line is" : `${sp.needsCount} lines are`} still in Other. Until you sort {sp.needsCount === 1 ? "it" : "them"}, {sp.needsCount === 1 ? "it counts" : "they count"} as Groceries.{" "}
                  <Link href={`${base}/${id}/edit`} className="font-semibold underline" data-testid="sort-lines">Sort the lines</Link>
                </p>
              )}
            </>
          </SetupCard>
        );
      })()}

      <SetupCard icon={ListChecks} title="Items" help="What you bought" end={<HeaderChip>{items.length}</HeaderChip>} bodyClassName="space-y-2">
          {items.length === 0 ? <p className="text-sm text-muted-foreground">No items saved for this receipt.</p> : items.map((it) => (
            <div key={it.id} className="flex items-center justify-between gap-3 border-b py-2 last:border-0">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{it.name}</p>
                <p className="text-xs text-muted-foreground">{it.category}{(() => { const u = effectiveUnit(it.unit, it.quantity); return u ? ` · ${it.quantity} ${u} at ${fmt(it.unit_price)} / ${u}` : it.quantity !== 1 ? ` · ${it.quantity} × ${fmt(it.unit_price)}` : ""; })()}</p>
              </div>
              <p className="text-sm font-semibold tabular-nums"><Money amount={it.line_total} currency={receipt.currency} /></p>
            </div>
          ))}
      </SetupCard>

      {receipt.notes && <p className="text-sm text-muted-foreground">{receipt.notes}</p>}
      {image && (
        <SetupCard icon={ImageIcon} title="Receipt photo" help="As you scanned it">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt="Receipt" decoding="async" className="w-full rounded-lg border" />
        </SetupCard>
      )}
    </div>
  );
}
