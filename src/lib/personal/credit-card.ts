/**
 * Credit card: what is charged to the card each month and what is paid to clear it.
 * Spending counts when the card is charged. A payment to the card is a transfer that clears the balance, never spending again.
 * Amounts are kept in the currency they happened in; totals in either currency use one USD to AWG rate. Pure rules, tested.
 */
import { round2 } from "@/lib/personal/money";
import { monthStart, shiftMonth } from "@/lib/personal/utilities";

export type CardCurrency = "AWG" | "USD";
export type CardCharge = { id: string; kind: "purchase" | "grocery" | "subscription" | "iptv"; label: string; date: string; amount: number; currency: CardCurrency };
export type CardPayment = { id: string; paid_on: string; amount: number; currency: CardCurrency; note?: string | null; source?: "manual" | "auto" };
export type CardSettings = { tracking_from: string | null; include_iptv: boolean; auto_amount: number | null; auto_currency: CardCurrency | null; auto_day: number | null };
export const KIND_LABEL: Record<CardCharge["kind"], string> = { purchase: "Purchase", grocery: "Groceries", subscription: "Subscription", iptv: "IPTV provider fee" };

const EPS = 0.005;
export const isCardCurrency = (c: unknown): c is CardCurrency => c === "AWG" || c === "USD";

/** An amount in AWG or USD, in the other currency at the rate (AWG per 1 USD). */
export const inAwg = (amount: number, currency: CardCurrency, rate: number) => (currency === "AWG" ? amount : amount * rate);
export const inUsd = (amount: number, currency: CardCurrency, rate: number) => (currency === "USD" ? amount : amount / rate);

export type Both = { awg: number; usd: number };
/** A set of amounts as one total in AWG and one in USD. */
export function totalBoth(items: { amount: number; currency: CardCurrency }[], rate: number): Both {
  let awg = 0, usd = 0;
  for (const i of items) { awg += inAwg(i.amount, i.currency, rate); usd += inUsd(i.amount, i.currency, rate); }
  return { awg: round2(awg), usd: round2(usd) };
}

export type CardMonth = {
  month: string; charged: Both; chargedRaw: { AWG: number; USD: number };
  /** how much of the month's charges the payments made so far cover (oldest month first) */
  covered: Both; left: Both; status: "open" | "cleared"; charges: CardCharge[];
};
export type CardView = {
  from: string; months: CardMonth[];
  /** payments inside the tracked months, newest first */
  payments: CardPayment[]; paid: Both; charged: Both;
  /** still on the card: everything charged minus everything paid since tracking started (never below 0) */
  balance: Both;
};

/** Where tracking starts: the month saved, or last month when nothing is saved. */
export const trackingStart = (saved: string | null | undefined, today: string) => (saved ? monthStart(saved) : shiftMonth(monthStart(today), -1));

/**
 * The card month by month from where tracking started to this month. Payments clear the oldest month first,
 * so an unpaid month stays open until it is covered.
 */
export function cardView(charges: CardCharge[], payments: CardPayment[], from: string, today: string, rate: number): CardView {
  const thisMonth = monthStart(today);
  const first = monthStart(from) > thisMonth ? thisMonth : monthStart(from);
  const keys: string[] = [];
  for (let m = first; m <= thisMonth; m = shiftMonth(m, 1)) keys.push(m);
  const inWindow = (d: string) => monthStart(d) >= first && monthStart(d) <= thisMonth;
  const mine = charges.filter((c) => inWindow(c.date));
  const pays = payments.filter((p) => p.paid_on >= first).sort((a, b) => b.paid_on.localeCompare(a.paid_on));
  const paid = totalBoth(pays, rate);
  // payments are applied in USD terms and AWG terms alike: the share of each month that is covered is the same in both
  let rest = paid.awg;
  const months: CardMonth[] = keys.map((month) => {
    const list = mine.filter((c) => monthStart(c.date) === month).sort((a, b) => b.date.localeCompare(a.date));
    const charged = totalBoth(list, rate);
    const raw = { AWG: round2(list.filter((c) => c.currency === "AWG").reduce((t, c) => t + c.amount, 0)), USD: round2(list.filter((c) => c.currency === "USD").reduce((t, c) => t + c.amount, 0)) };
    const cover = Math.min(rest, charged.awg);
    rest = round2(rest - cover);
    const share = charged.awg > EPS ? cover / charged.awg : 1;
    const covered: Both = { awg: round2(cover), usd: round2(charged.usd * share) };
    const left: Both = { awg: round2(charged.awg - covered.awg), usd: round2(charged.usd - covered.usd) };
    return { month, charged, chargedRaw: raw, covered, left, status: left.awg < EPS ? "cleared" : "open", charges: list };
  });
  const charged = totalBoth(mine, rate);
  const balance: Both = { awg: Math.max(0, round2(charged.awg - paid.awg)), usd: Math.max(0, round2(charged.usd - paid.usd)) };
  return { from: first, months: months.reverse(), payments: pays, paid, charged, balance };
}

/** The date the bank will pay next: day N of this month if it is still ahead, otherwise next month (short months use their last day). */
export function nextAutoPayment(s: Pick<CardSettings, "auto_amount" | "auto_currency" | "auto_day">, today: string): { date: string; amount: number; currency: CardCurrency } | null {
  if (!s.auto_day || !s.auto_amount || !s.auto_currency) return null;
  const on = (m: string) => `${m.slice(0, 7)}-${String(Math.min(s.auto_day as number, new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate())).padStart(2, "0")}`;
  const here = on(monthStart(today));
  return { date: here >= today ? here : on(shiftMonth(monthStart(today), 1)), amount: s.auto_amount, currency: s.auto_currency };
}

/** Whether the automatic payment is due today and not yet made this month. */
export function autoPaymentDue(s: Pick<CardSettings, "auto_amount" | "auto_currency" | "auto_day">, alreadyThisMonth: boolean, today: string): boolean {
  if (alreadyThisMonth || !s.auto_day || !s.auto_amount || !s.auto_currency) return false;
  const last = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
  return Number(today.slice(8, 10)) >= Math.min(s.auto_day, last);
}

export type PaymentInput = { amount: string; currency: CardCurrency; paidOn: string; note: string };
export function validatePayment(i: PaymentInput, today: string): { ok: true; value: { amount: number; currency: CardCurrency; paid_on: string; note: string | null } } | { ok: false; error: string } {
  const n = Number(i.amount.replace(",", "."));
  if (!i.amount.trim() || !Number.isFinite(n) || n <= 0 || n >= 1e8) return { ok: false, error: "Enter the amount you paid to the card." };
  if (!isCardCurrency(i.currency)) return { ok: false, error: "Pick AWG or USD." };
  const on = /^\d{4}-\d{2}-\d{2}$/.test(i.paidOn) ? i.paidOn : today;
  if (on > today) return { ok: false, error: "The payment date cannot be in the future." };
  return { ok: true, value: { amount: round2(n), currency: i.currency, paid_on: on, note: i.note.trim().slice(0, 200) || null } };
}

/** What the setting form saves for the automatic bank payment (all three, or none). */
export function validateAuto(amount: string, currency: CardCurrency, day: string): { ok: true; value: { auto_amount: number | null; auto_currency: CardCurrency | null; auto_day: number | null } } | { ok: false; error: string } {
  if (!amount.trim() && !day.trim()) return { ok: true, value: { auto_amount: null, auto_currency: null, auto_day: null } };
  const n = Number(amount.replace(",", ".")), d = Number(day);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, error: "Enter the amount the bank takes." };
  if (!Number.isInteger(d) || d < 1 || d > 31) return { ok: false, error: "The day must be from 1 to 31." };
  return { ok: true, value: { auto_amount: round2(n), auto_currency: currency, auto_day: d } };
}
