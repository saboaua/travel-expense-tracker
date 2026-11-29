"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Sparkles, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TileButton } from "@/components/ui/TileButton";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { PriceSearch } from "@/components/personal/PriceSearch";
import { GroceryPrices } from "@/components/personal/GroceryPrices";
import { BestStore } from "@/components/personal/BestStore";
import { usePriceBase } from "@/components/personal/use-price-base";

type Tab = "items" | "list";
const PATH: Record<Tab, string> = { items: "/personal/groceries/prices", list: "/personal/groceries/basket" };

/**
 * One Prices page: a search for any item on top, then two sections. My items is the Price tracker (what you buy, how it moved, where it
 * is cheapest); My list is the cheapest store for your list. The Smart cart (Pro) is its own button. Both old addresses open this page on
 * the matching section.
 */
export function PricesHub({ initial }: { initial: Tab }) {
  const [tab, setTab] = useState<Tab>(initial);
  const base = usePriceBase();
  const pick = (t: Tab) => { setTab(t); try { window.history.replaceState(null, "", PATH[t]); } catch { /* the address is only a convenience */ } };
  return (
    <div className={`${PAGE_WIDTH.wide} space-y-4 p-4 pb-28 md:p-8`}>
      <Link href="/personal/groceries" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Groceries</Link>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-3 text-2xl font-bold md:text-3xl"><TileButton id="prices" icon={TrendingUp} tone="groceries" />Prices</h1>
          <p className="mt-1 text-sm text-muted-foreground">Your receipts, community prices and online price lists</p>
        </div>
        <Link href="/personal/groceries/smart-cart" className="shrink-0">
          <Button variant="outline" className="h-11 gap-2" data-testid="prices-smart-cart"><Sparkles className="h-4 w-4" aria-hidden="true" />Smart cart<span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">Pro</span></Button>
        </Link>
      </div>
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
