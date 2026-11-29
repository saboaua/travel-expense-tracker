"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { Money } from "@/components/ui/money";
import { priceSummary } from "@/lib/personal/price-compare";
import { usePro } from "@/lib/use-pro";
import { TileButton } from "@/components/ui/TileButton";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { PriceSearch } from "@/components/personal/PriceSearch";
import { GroceryPrices } from "@/components/personal/GroceryPrices";
import { BestStore } from "@/components/personal/BestStore";
import { usePriceBase } from "@/components/personal/use-price-base";

type Tab = "items" | "list";
const PATH: Record<Tab, string> = { items: "/personal/groceries/prices", list: "/personal/groceries/basket" };

/** The Pro feature, front and centre: what it does, what switching shops could save on what you buy, and one button. */
function SmartCartBanner({ saving, currency }: { saving: number; currency: string }) {
  const pro = usePro();
  return (
    <Link href="/personal/groceries/smart-cart" data-testid="prices-smart-cart" className="block rounded-2xl bg-blue-800 p-4 text-white shadow-md transition-colors hover:bg-blue-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      <span className="flex items-center gap-2 text-base font-bold"><Sparkles className="h-5 w-5" aria-hidden="true" />Smart cart<span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-bold">PRO</span></span>
      <span className="mt-1.5 block text-sm text-white/85">{pro ? "Plan your usual run across shops, with driving cost." : "Your usual cart priced at every shop, with driving cost and a plan for the week."}</span>
      <span className="mt-3 flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-1.5 text-sm" data-testid="prices-smart-cart-saving"><TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />{saving > 0 ? <span>Could save about <b><Money amount={saving} currency={currency} className="text-sm" /></b> on what you buy</span> : <span>See where your usual cart costs least</span>}</span>
        <span className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-white px-4 text-sm font-bold text-blue-800">{pro ? "Open your cart" : "Plan my run"}</span>
      </span>
    </Link>
  );
}

/**
 * One Prices page: a search for any item on top, then two sections. My items is the Price tracker (what you buy, how it moved, where it
 * is cheapest); My list is the cheapest store for your list. The Smart cart (Pro) is a banner under the title. Both old addresses open this page on
 * the matching section.
 */
export function PricesHub({ initial }: { initial: Tab }) {
  const [tab, setTab] = useState<Tab>(initial);
  const base = usePriceBase();
  const pick = (t: Tab) => { setTab(t); try { window.history.replaceState(null, "", PATH[t]); } catch { /* the address is only a convenience */ } };
  return (
    <div className={`${PAGE_WIDTH.wide} space-y-4 p-4 pb-28 md:p-8`}>
      <Link href="/personal/groceries" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Groceries</Link>
      <div>
        <h1 className="flex items-center gap-3 text-2xl font-bold md:text-3xl"><TileButton id="prices" icon={TrendingUp} tone="groceries" />Prices</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your receipts, community prices and online price lists</p>
      </div>
      <SmartCartBanner saving={priceSummary(base.inCur).saveTotal} currency={base.currency} />
      <PriceSearch products={base.inCur} currency={base.currency} country={base.country} />
      <div role="tablist" aria-label="Prices" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" data-testid="prices-tabs">
        {([["items", "My items"], ["list", "My list"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} data-testid={`prices-tab-${id}`} onClick={() => pick(id)} className={`min-h-11 rounded-lg text-sm font-semibold transition-colors ${tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>{label}</button>
        ))}
      </div>
      {tab === "items" ? <GroceryPrices embedded /> : <BestStore embedded />}
    </div>
  );
}
