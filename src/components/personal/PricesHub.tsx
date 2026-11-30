"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight, Plus, ScanLine, Sparkles, Tag, TrendingUp } from "lucide-react";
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

/** The Pro feature as one line: the saving from your own prices when there is one, and where it leads. */
function SmartCartBar({ saving, currency }: { saving: number; currency: string }) {
  const pro = usePro();
  return (
    <Link href="/personal/groceries/smart-cart" data-testid="prices-smart-cart" className="flex min-h-12 items-center gap-2 rounded-xl bg-primary px-3.5 py-2 text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      <Sparkles className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
      <span className="text-sm font-bold">Smart cart</span>
      <span className="rounded-full bg-white/25 px-2 py-0.5 text-xs font-bold">PRO</span>
      <span className="min-w-0 flex-1 truncate text-right text-xs" data-testid="prices-smart-cart-saving">{saving > 0 ? <>Save about <b><Money amount={saving} currency={currency} className="text-xs" /></b></> : pro ? "Open your cart" : "Plan your usual run"}</span>
      <ChevronRight className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
    </Link>
  );
}

/** The + next to the search: add a price by hand or scan a receipt. */
function AddMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const item = "flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Add a price or scan a receipt" aria-haspopup="menu" aria-expanded={open} data-testid="prices-add" className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"><Plus className="h-5 w-5" aria-hidden="true" /></button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-40 w-52 rounded-xl border bg-popover p-1 shadow-lg">
          <Link role="menuitem" href="/personal/groceries/price-check" className={item} data-testid="tracker-price-check"><Tag className="h-4 w-4 text-primary" aria-hidden="true" />Add a price</Link>
          <Link role="menuitem" href="/personal/groceries/new" className={item} data-testid="prices-scan"><ScanLine className="h-4 w-4 text-primary" aria-hidden="true" />Scan receipt</Link>
        </div>
      )}
    </div>
  );
}

/**
 * One Prices page: a search for any item on top, then two sections. My items is the Price tracker (what you buy, how it moved, where it
 * is cheapest); My list is the cheapest store for your list. The Smart cart (Pro) is a banner under the title. Both old addresses open this page on
 * the matching section.
 */
export function PricesHub({ initial }: { initial: Tab }) {
  const [tab, setTab] = useState<Tab>(initial);
  const [typed, setTyped] = useState("");
  const base = usePriceBase();
  const pick = (t: Tab) => { setTab(t); try { window.history.replaceState(null, "", PATH[t]); } catch { /* the address is only a convenience */ } };
  return (
    <div className={`${PAGE_WIDTH.wide} space-y-4 p-4 pb-28 md:p-8`}>
      <Link href="/personal/groceries" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Groceries</Link>
      <div>
        <h1 className="flex items-center gap-3 text-2xl font-bold md:text-3xl"><TileButton id="prices" icon={TrendingUp} tone="groceries" />Prices</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your receipts, community prices and online price lists</p>
      </div>
      <SmartCartBar saving={priceSummary(base.inCur).saveTotal} currency={base.currency} />
      <PriceSearch products={base.inCur} currency={base.currency} country={base.country} onQuery={setTyped} trailing={<AddMenu />} />
      <div className="sticky top-[calc(2.75rem+env(safe-area-inset-top))] z-20 -mx-4 bg-background px-4 py-2 md:top-0 md:-mx-8 md:px-8"><div role="tablist" aria-label="Prices" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" data-testid="prices-tabs">
        {([["items", "My items"], ["list", "My list"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} data-testid={`prices-tab-${id}`} onClick={() => pick(id)} className={`min-h-11 rounded-lg text-sm font-semibold transition-colors ${tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>{label}</button>
        ))}
      </div>
      </div>
      {tab === "items" ? <GroceryPrices embedded query={typed} /> : <BestStore embedded />}
    </div>
  );
}
