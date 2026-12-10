"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ToggleChip } from "@/components/ui/chip";
import Link from "next/link";
import { Armchair, Bell, Bot, CheckCircle2, Coins, Fuel, Hammer, Lock, Package, PawPrint, Pill, Plus, Search, ShoppingBasket, ShoppingBag, ShoppingCart, Shirt, Smartphone, Store, Tags, Truck, Utensils, Zap } from "lucide-react";
import { shopIcon, type ShopIcon } from "@/lib/personal/shop-icon";
import { useReceiptTypes } from "@/lib/use-receipt-types";
import { createClient } from "@/lib/supabase/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SetupCard } from "@/components/ui/setup-card";
import { IconTile } from "@/components/ui/icon-tile";
import { Money } from "@/components/ui/money";
import { AmountField } from "@/components/personal/AmountField";
import { MarkPaidSheet } from "@/components/personal/MarkPaidSheet";
import { toUsd } from "@/lib/currencies";
import { useCurrencies } from "@/lib/use-currencies";
import { useUsdRate } from "@/lib/personal/use-rate";
import { useUtilityBills } from "@/lib/personal/use-utility-bills";
import { convert } from "@/lib/personal/money";
import { DESTS, fuelTotalRow, groceryTotalRow, topNames, type Dest } from "@/lib/personal/quick-targets";
import { parseAmount, QUICK_DEFAULT_CURRENCY } from "@/lib/personal/quick-spend";
import { UTILITY_KINDS, defaultBillMonth, dueBills, dueLabel, kindLabel, lastProvider, monthStart, usualLag, type BillRow } from "@/lib/personal/utilities";
import { browserOutbox } from "@/lib/outbox";
import { makeRowApi, saveRow } from "@/lib/row-outbox";
import { addDaysISO, cn, formatCurrency, todayISO } from "@/lib/utils";

const SHOP_GLYPH: Record<ShopIcon, typeof Store> = { package: Package, truck: Truck, bot: Bot, hammer: Hammer, sofa: Armchair, basket: ShoppingBasket, pill: Pill, fuel: Fuel, utensils: Utensils, paw: PawPrint, shirt: Shirt, phone: Smartphone, store: Store };
/** The small icon on a shop chip: what kind of place it is, from its name. */
function ShopGlyph({ name }: { name: string }) {
  const Icon = SHOP_GLYPH[shopIcon(name)];
  return <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

const label = "mb-1.5 block text-[13px] font-bold text-foreground/80";

const TILES: { id: Dest; icon: typeof Coins; tone: "groceries" | "shopping" | "projects" | "utilities" | "documents" | "spend" }[] = [
  { id: "groceries", icon: ShoppingCart, tone: "groceries" }, { id: "shopping", icon: ShoppingBag, tone: "shopping" }, { id: "fuel", icon: Fuel, tone: "projects" },
  { id: "utilities", icon: Zap, tone: "utilities" }, { id: "other", icon: Tags, tone: "documents" }, { id: "everyday", icon: Coins, tone: "spend" },
];

/** Where the amount goes. The group is the tile you pick. */
export function DestinationTiles({ value, onChange }: { value: Dest; onChange: (d: Dest) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Where did it go?" data-testid="quick-dests">
      {TILES.map((t) => {
        const on = value === t.id;
        const Icon = t.icon;
        return (
          <Button variant="ghost" key={t.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(t.id)} data-testid={`dest-${t.id}`}
            className={cn("h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto", "flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border px-1 py-2.5 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", on ? "border-primary bg-primary/5 font-extrabold" : "bg-card font-semibold hover:bg-accent")}>
            <IconTile tone={t.tone} className="h-9 w-9"><Icon className="h-[18px] w-[18px]" /></IconTile>
            {DESTS.find((d) => d.id === t.id)?.label}
          </Button>
        );
      })}
    </div>
  );
}

/** The date row all three share. */
function DateRow({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const today = todayISO(), yesterday = addDaysISO(today, -1);
  const [pick, setPick] = useState(false);
  return (
    <div>
      <span className={label}>Date</span>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Date">
        <ToggleChip onClick={() => { setPick(false); setDate(today); }} on={!pick && date === today}>Today</ToggleChip>
        <ToggleChip onClick={() => { setPick(false); setDate(yesterday); }} on={!pick && date === yesterday}>Yesterday</ToggleChip>
        <ToggleChip onClick={() => setPick(true)} on={pick}>Pick a date</ToggleChip>
      </div>
      {pick && <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="mt-2 h-12" aria-label="Date" />}
    </div>
  );
}

/** The amount with AWG/USD only: grocery totals and fuel fill-ups are kept in one of those two. */
function useMoney() {
  const currencies = useCurrencies();
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(QUICK_DEFAULT_CURRENCY);
  const { rate, setRate } = useUsdRate(currency);
  const choices = currencies.some((c) => c.code === "USD") && currencies.some((c) => c.code === QUICK_DEFAULT_CURRENCY) ? [QUICK_DEFAULT_CURRENCY, "USD"] : [QUICK_DEFAULT_CURRENCY, "USD"];
  return { amount, setAmount, currency, setCurrency, rate, setRate, choices };
}

/** Names you used before, newest first. Reads one column; nothing when the table is empty or missing. */
function useRecent(table: string, nameCol: string, dateCol: string, area?: string): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let q = createClient().from(table).select(nameCol);
    if (area) q = q.eq("area", area);
    q.order(dateCol, { ascending: false }).limit(200)
      .then(({ data }) => setNames(topNames(((data ?? []) as unknown as Record<string, string | null>[]).map((r) => r[nameCol]))));
  }, [table, nameCol, dateCol, area]);
  return names;
}

async function userId(): Promise<string> {
  const { data: { session } } = await createClient().auth.getSession();
  if (!session) throw new Error("Sign in again to save.");
  return session.user.id;
}

const SHAPES = {
  groceries: { title: "Groceries total", help: "Just the amount and the store", icon: ShoppingCart, id: "quick-groceries", table: "grocery_receipts", summary: "Groceries · total only", href: "/personal/groceries", see: "See Groceries", ask: "Which store?", name: "Store name", type: "Type the store", more: "Other store…" },
  shopping: { title: "Shopping total", help: "Just the amount and the shop", icon: ShoppingBag, id: "quick-shopping", table: "grocery_receipts", summary: "Shopping · total only", href: "/personal/shopping", see: "See Shopping", ask: "Which shop?", name: "Shop name", type: "Type the shop", more: "Other shop…" },
  other: { title: "Other total", help: "Pick the type, then the amount and the shop", icon: Tags, id: "quick-other", table: "grocery_receipts", summary: "Total only", href: "/personal/types", see: "See your types", ask: "Which shop or place?", name: "Shop or place", type: "Type the name", more: "Somewhere else…" },
} as const;

/**
 * Pick a place you used before, or add a new one: a search box that also takes a new name, the places you used (filtered as you type),
 * and an "Add another" row that jumps to the box. The typed text is the name when no chip is chosen.
 */
function PlacePicker({ id, question, hint, names, value, onChange, glyph, placeholder, noun, inputTestId, addTestId }: {
  id: string; question: string; hint?: string; names: string[]; value: string; onChange: (v: string) => void; glyph: (name: string) => React.ReactNode;
  placeholder: string; /** "shop" or "station", for the Add row */ noun: string; inputTestId?: string; addTestId?: string;
}) {
  const box = useRef<HTMLInputElement>(null);
  const q = value.trim().toLowerCase();
  const shown = names.filter((n) => !q || n.toLowerCase().includes(q) || n.toLowerCase() === q);
  const exact = names.some((n) => n.toLowerCase() === q);
  const adding = q.length > 0 && !exact;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-bold text-foreground/80" id={id}>{question}{hint && <span className="font-normal text-muted-foreground"> {hint}</span>}</span>
        {names.length > 0 && <span className="text-xs text-muted-foreground">Recent picks</span>}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input ref={box} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={120} className="h-12 pl-10 text-base" aria-label={placeholder} data-testid={inputTestId} />
      </div>
      {shown.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-labelledby={id}>
          {shown.map((n) => <ToggleChip key={n} onClick={() => onChange(n)} on={n.toLowerCase() === q}>{glyph(n)}{n}</ToggleChip>)}
        </div>
      )}
      <Button type="button" variant="ghost" onClick={() => box.current?.focus()} data-testid={addTestId}
        className="mt-2.5 h-12 w-full gap-2 rounded-xl border border-dashed bg-muted/30 text-sm font-semibold text-primary hover:bg-muted/50">
        <Plus className="h-4 w-4" aria-hidden="true" />{adding ? `Add “${value.trim()}” as a new ${noun}` : `Add another ${noun}`}
      </Button>
    </div>
  );
}

/** One amount and a store, saved as a total-only receipt where a scanned one would go: Groceries, Shopping, or one of your own types under Other. */
function QuickTotal({ area }: { area: keyof typeof SHAPES }) {
  const shape = SHAPES[area];
  const types = useReceiptTypes();
  const [typeId, setTypeId] = useState("");
  const m = useMoney();
  const stores = useRecent("grocery_receipts", "store", "purchase_date", area === "groceries" ? undefined : area);
  const [store, setStore] = useState("");
  const [date, setDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); setDone(null);
    const amt = parseAmount(m.amount);
    if (amt == null) return setError("Enter the amount you spent.");
    if (area === "other" && !typeId) return setError("Choose the type first.");
    const row = groceryTotalRow({ store, date, amount: amt, currency: m.currency, area, typeId });
    if (!row) return setError("Choose the store, or type its name.");
    setSaving(true);
    try {
      const supabase = createClient();
      await saveRow({ api: makeRowApi(supabase), store: browserOutbox, userId: await userId(), table: shape.table, row, label: row.store, summary: shape.summary });
      setDone(`Saved: ${formatCurrency(amt, m.currency)} at ${row.store}`);
      m.setAmount(""); setStore(""); setDate(todayISO()); setTypeId("");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} data-testid={shape.id}>
    <SetupCard icon={shape.icon} title={shape.title} help={shape.help} bodyClassName="space-y-4">
      {area === "other" && (
        <div>
          <span className={label} id="qo-type">What kind?</span>
          {types.types.length === 0 ? <p className="text-sm text-muted-foreground">You have no types yet. <Link href="/personal/types" className="font-semibold text-primary underline">Add one under Other</Link>.</p> : (
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="qo-type" data-testid="qo-types">
              {types.types.map((t) => <ToggleChip key={t.id} onClick={() => setTypeId(t.id)} on={typeId === t.id} data-testid="qo-type">{t.name}</ToggleChip>)}
            </div>
          )}
        </div>
      )}
      <div><label htmlFor="qg-amount" className={label}>Amount</label><AmountField id="qg-amount" amount={m.amount} onAmount={m.setAmount} currency={m.currency} onCurrency={m.setCurrency} choices={m.choices} others={[]} rate={m.rate} onRate={m.setRate} /></div>
      <PlacePicker id="qg-store" question={shape.ask} names={stores} value={store} onChange={setStore} glyph={(n) => <ShopGlyph name={n} />} placeholder="Search or type a shop…" noun="shop" inputTestId="store-name" addTestId="store-other" />
      <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[13px] leading-relaxed text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-50">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Saved as a total with the {area === "groceries" ? "store" : "shop"}. No receipt needed. It is private and never goes to community prices.</span>
      </div>
      <DateRow date={date} setDate={setDate} />
      {error && <Alert>{error}</Alert>}
      {done && <Alert variant="success" data-testid="quick-dest-done">{done}. <Link href={area === "other" && typeId ? `/personal/types/${typeId}` : shape.href} className="font-semibold underline">{shape.see}</Link></Alert>}
      <Button type="submit" disabled={saving} className="h-12 w-full text-base" data-testid="quick-dest-save">{saving ? "Saving..." : "Save"}</Button>
    </SetupCard>
    </form>
  );
}

export const QuickGroceries = () => <QuickTotal area="groceries" />;
export const QuickShopping = () => <QuickTotal area="shopping" />;
export const QuickOther = () => <QuickTotal area="other" />;

export function QuickFuel() {
  const m = useMoney();
  const stations = useRecent("fuel_fillups", "station", "fill_date");
  const [station, setStation] = useState("");
  const [litres, setLitres] = useState("");
  const [date, setDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); setDone(null);
    const amt = parseAmount(m.amount);
    if (amt == null) return setError("Enter the amount you paid.");
    const q = litres.trim() ? parseAmount(litres) : null;
    if (litres.trim() && q == null) return setError("Litres must be a number, or leave it empty.");
    const row = fuelTotalRow({ date, amount: amt, currency: m.currency, usd: convert(amt, m.currency, "USD") ?? toUsd(amt, Number(m.rate) || 1), station, quantity: q });
    if (!row) return setError("Enter the amount you paid.");
    setSaving(true);
    try {
      await saveRow({ api: makeRowApi(createClient()), store: browserOutbox, userId: await userId(), table: "fuel_fillups", row, label: station.trim() || "Fuel fill-up", summary: "Fuel · new" });
      setDone(`Saved: ${formatCurrency(amt, m.currency)}${station.trim() ? ` at ${station.trim()}` : ""}`);
      m.setAmount(""); setStation(""); setLitres(""); setDate(todayISO());
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} data-testid="quick-fuel">
    <SetupCard icon={Fuel} title="Fuel fill-up" help="Amount, station and litres" bodyClassName="space-y-4">
      <div><label htmlFor="qf-amount" className={label}>Amount</label><AmountField id="qf-amount" amount={m.amount} onAmount={m.setAmount} currency={m.currency} onCurrency={m.setCurrency} choices={m.choices} others={[]} rate={m.rate} onRate={m.setRate} /></div>
      <PlacePicker id="qf-station" question="Which station?" hint="(optional)" names={stations} value={station} onChange={setStation} glyph={() => <Fuel className="h-4 w-4 shrink-0" aria-hidden="true" />} placeholder="Search or type a station…" noun="station" />
      <div><label htmlFor="qf-litres" className={label}>Litres <span className="font-normal text-muted-foreground">(optional, to track price and use)</span></label><Input id="qf-litres" inputMode="decimal" value={litres} onChange={(e) => setLitres(e.target.value)} placeholder="Add litres" className="h-12 text-base" /></div>
      <DateRow date={date} setDate={setDate} />
      {error && <Alert>{error}</Alert>}
      {done && <Alert variant="success" data-testid="quick-dest-done">{done}. <Link href="/personal/fuel" className="font-semibold underline">See Fuel</Link></Alert>}
      <Button type="submit" disabled={saving} className="h-12 w-full text-base" data-testid="quick-dest-save">{saving ? "Saving..." : "Save"}</Button>
    </SetupCard>
    </form>
  );
}

export function QuickUtilities() {
  const { rows, error: loadError, reload } = useUtilityBills();
  const [paying, setPaying] = useState<BillRow | null>(null);
  const [another, setAnother] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const waiting = useMemo(() => dueBills(rows ?? []), [rows]);
  const kindsWaiting = new Set(waiting.map((b) => b.kind));

  return (
    <SetupCard icon={Zap} title="Utilities" help="Mark a bill paid or add one" bodyClassName="space-y-4" data-testid="quick-utilities">
      {loadError && <Alert>{loadError}</Alert>}
      {done && <Alert variant="success" data-testid="quick-dest-done"><CheckCircle2 className="mr-1 inline h-4 w-4" aria-hidden="true" />{done}</Alert>}
      {waiting.length > 0 && (
        <div>
          <span className={label}>Waiting to be paid</span>
          <ul className="space-y-2">
            {waiting.map((b) => {
              const due = dueLabel(b, todayISO());
              return (
                <li key={b.id}>
                  <Button variant="ghost" type="button" onClick={() => { setDone(null); setPaying(b); }} data-testid="quick-bill" className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto flex min-h-[62px] w-full items-center gap-3 rounded-2xl border bg-background px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    <IconTile tone="utilities" className="h-10 w-10"><Zap className="h-5 w-5" /></IconTile>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-extrabold">{kindLabel(b.kind)}{b.provider ? ` · ${b.provider}` : ""}</span><span className="block text-[12.5px] text-muted-foreground">{due.text} · <Money amount={Number(b.amount)} currency={b.currency} /></span></span>
                    <span className="shrink-0 text-xs font-bold text-primary">Mark paid</span>
                  </Button>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 flex items-start gap-2 text-xs text-muted-foreground"><Bell className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />Marking a bill paid stops its reminder. Nothing else changes.</p>
        </div>
      )}
      <div>
        {waiting.length > 0 && <span className={label}>Or</span>}
        {!another ? (
          <Button variant="ghost" type="button" onClick={() => setAnother(true)} data-testid="quick-another" className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto flex min-h-[62px] w-full items-center gap-3 rounded-2xl border bg-background px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <IconTile tone="fixed" className="h-10 w-10"><Plus className="h-5 w-5" /></IconTile>
            <span className="min-w-0 flex-1"><span className="block text-[14.5px] font-extrabold">Another utility</span><span className="block text-[12.5px] text-muted-foreground">Water, phone, internet, trash…</span></span>
          </Button>
        ) : (
          <AnotherUtility rows={rows ?? []} waitingKinds={kindsWaiting} onSaved={(t) => { setDone(t); setAnother(false); reload(); }} onCancel={() => setAnother(false)} />
        )}
      </div>
      {rows !== null && waiting.length === 0 && !another && <p className="text-sm text-muted-foreground">No bills waiting. Add the one you just paid.</p>}
      {paying && <MarkPaidSheet bill={paying} onClose={() => setPaying(null)} onSaved={() => { setDone(`${kindLabel(paying.kind)} marked paid`); setPaying(null); reload(); }} />}
    </SetupCard>
  );
}

function AnotherUtility({ rows, waitingKinds, onSaved, onCancel }: { rows: BillRow[]; waitingKinds: Set<string>; onSaved: (text: string) => void; onCancel: () => void }) {
  const m = useMoney();
  const [kind, setKind] = useState<string>("water");
  const [provider, setProvider] = useState("");
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usual = useMemo(() => lastProvider(rows, kind), [rows, kind]);
  const shown = touched ? provider : usual ?? "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    const amt = parseAmount(m.amount);
    if (amt == null) return setError("Enter the amount you paid.");
    const rateNum = m.currency === "USD" ? 1 : Number(m.rate);
    if (!(rateNum > 0)) return setError("Enter an exchange rate to USD.");
    setSaving(true);
    try {
      const today = todayISO();
      const prov = shown.trim() || null;
      const row = { kind, provider: prov, bill_month: defaultBillMonth(today, usualLag(rows, kind, prov)) || monthStart(today), amount: amt, currency: m.currency, exchange_rate: rateNum, amount_usd: toUsd(amt, rateNum), paid_on: today, due_date: null, notes: null };
      await saveRow({ api: makeRowApi(createClient()), store: browserOutbox, userId: await userId(), table: "utility_bills", row, label: `${kindLabel(kind)} bill`, summary: "Utility bill · paid" });
      onSaved(`Saved: ${formatCurrency(amt, m.currency)} for ${kindLabel(kind).toLowerCase()}`);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border bg-background p-3" data-testid="quick-another-form">
      <div>
        <span className={label} id="qu-kind">Which utility?</span>
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby="qu-kind">
          {UTILITY_KINDS.map((k) => <ToggleChip key={k.id} onClick={() => { setKind(k.id); setTouched(false); }} on={kind === k.id}>{k.label}</ToggleChip>)}
        </div>
        {waitingKinds.has(kind) && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300" data-testid="quick-kind-waiting">You already have a {kindLabel(kind).toLowerCase()} bill waiting. Pick it above if this is the same one.</p>}
      </div>
      <div><label htmlFor="qu-provider" className={label}>Company <span className="font-normal text-muted-foreground">(optional)</span></label><Input id="qu-provider" value={shown} onChange={(e) => { setProvider(e.target.value); setTouched(true); }} maxLength={80} className="h-12 text-base" /></div>
      <div><label htmlFor="qu-amount" className={label}>Amount paid today</label><AmountField id="qu-amount" amount={m.amount} onAmount={m.setAmount} currency={m.currency} onCurrency={m.setCurrency} choices={m.choices} others={[]} rate={m.rate} onRate={m.setRate} /></div>
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="h-12 flex-1" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving} className="h-12 flex-1 text-base" data-testid="quick-dest-save">{saving ? "Saving..." : "Save paid bill"}</Button>
      </div>
    </form>
  );
}

