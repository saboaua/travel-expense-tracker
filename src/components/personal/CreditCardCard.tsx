"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, CreditCard } from "lucide-react";
import { useCreditCard } from "@/lib/personal/use-credit-card";
import { nextAutoPayment, type Both, type CardCurrency } from "@/lib/personal/credit-card";
import { formatCurrency } from "@/lib/utils";

const KEY = "cc-currency";
/** Which currency leads on the card: remembered on this device (never needed for anything else). */
export function useCardCurrency(): [CardCurrency, (c: CardCurrency) => void] {
  const [c, setC] = useState<CardCurrency>("AWG");
  useEffect(() => { try { if (localStorage.getItem(KEY) === "USD") setC("USD"); } catch { /* private mode */ } }, []);
  return [c, (v) => { setC(v); try { localStorage.setItem(KEY, v); } catch { /* private mode */ } }];
}
export const pick = (b: Both, c: CardCurrency) => (c === "USD" ? b.usd : b.awg);
export const other = (c: CardCurrency): CardCurrency => (c === "USD" ? "AWG" : "USD");
export const both = (b: Both, lead: CardCurrency) => `${formatCurrency(pick(b, lead), lead)} · ${formatCurrency(pick(b, other(lead)), other(lead))}`;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" });
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]}${m.slice(0, 4) === new Date().getFullYear().toString() ? "" : ` ${m.slice(0, 4)}`}`;

/** The credit card on the Personal dashboard: what was charged this month, what was paid to the card, and what is still on it. */
export function CreditCardCard() {
  const cc = useCreditCard();
  const [lead] = useCardCurrency();
  if (cc.loading) return null;
  const thisMonth = cc.view.months[0];
  // nothing charged or paid yet and nothing set up: stay out of the way
  if (!thisMonth || (cc.charges.length === 0 && cc.payments.length === 0 && cc.settings.auto_day == null)) return null;
  const next = nextAutoPayment(cc.settings, cc.today);
  const earlier = cc.view.months.slice(1, 3).filter((m) => m.charged.awg > 0);
  const owing = cc.view.balance.awg > 0.005;
  const pct = thisMonth.charged.awg > 0 ? Math.min(100, Math.round((cc.view.paid.awg / Math.max(cc.view.charged.awg, 0.01)) * 100)) : 0;
  return (
    <section aria-labelledby="cc-card-h" className="rounded-2xl border bg-card p-4 shadow-sm" data-testid="cc-card">
      <Link href="/personal/fixed/credit-card" className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg">
        <span className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-blue-600" aria-hidden="true" /><h2 id="cc-card-h" className="text-base font-bold">Credit card</h2></span>
          <span className="flex items-center gap-1"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${owing ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100" : "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200"}`} data-testid="cc-status">{owing ? "Open" : "Cleared"}</span><ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" /></span>
        </span>
        <span className="mt-2 block text-sm text-muted-foreground">Charged in {monthLabel(thisMonth.month)}</span>
        <span className="block text-2xl font-semibold" data-testid="cc-charged">{formatCurrency(pick(thisMonth.charged, lead), lead)}</span>
        <span className="block text-sm text-muted-foreground" data-testid="cc-charged-other">{formatCurrency(pick(thisMonth.charged, other(lead)), other(lead))}</span>
        <span className="mt-2 block h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full bg-indigo-600" style={{ width: `${owing ? pct : 100}%` }} /></span>
        <span className="mt-1 block text-xs text-muted-foreground" data-testid="cc-paid">Paid to the card {formatCurrency(pick(cc.view.paid, lead), lead)}</span>
        <span className="mt-2 flex items-center justify-between border-t pt-2 text-sm"><span>Still on the card</span><b data-testid="cc-balance">{both(cc.view.balance, lead)}</b></span>
        {next && <span className="mt-1 block text-xs text-muted-foreground" data-testid="cc-next">Next bank payment {day(next.date)} · {formatCurrency(next.amount, next.currency)}</span>}
      </Link>
      {earlier.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {earlier.map((m) => (
            <li key={m.month} className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm" data-testid="cc-earlier">
              <span><b>{monthLabel(m.month)}</b> <span className="text-muted-foreground">charged {formatCurrency(pick(m.charged, lead), lead)}</span></span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${m.status === "open" ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100" : "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200"}`}>{m.status === "open" ? "Open" : "Cleared"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
