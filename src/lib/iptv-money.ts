/**
 * IPTV money: the client pays you in AWG, you pay your provider in USD. Each subscription period has one payment.
 * Profit = what the client paid (AWG) - the provider fee (USD x the rate saved with that payment). Pure rules, tested.
 */

/** The florin is pegged: 1 USD = 1.79 AWG. Used as the starting rate; the rate is saved with every payment. */
export const DEFAULT_RATE = 1.79;
/** A pending payment is a reminder to you at most this often (days). */
export const PENDING_NUDGE_DAYS = 7;

export type IptvPayment = {
  id: string; client_id: string; period_start: string; period_end: string;
  price_awg: number | null; fee_usd: number | null; rate: number | null;
  status: "paid" | "pending"; paid_amount_awg: number | null; paid_on: string | null; nudged_on?: string | null;
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = (v: unknown): number | null => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

/** What the provider fee is in AWG; null when no fee was entered. */
export const feeAwg = (p: Pick<IptvPayment, "fee_usd" | "rate">): number | null => (p.fee_usd == null ? null : r2(p.fee_usd * (p.rate ?? DEFAULT_RATE)));

/** Whether the payment has amounts at all. Payments of subscriptions that existed before this feature have none and are left out of the figures. */
export const hasAmounts = (p: IptvPayment) => p.paid_amount_awg != null || p.price_awg != null || p.fee_usd != null;

/** Profit of a paid period: paid - fee. Null while pending or when the amount paid is not known. */
export function profitOf(p: IptvPayment): number | null {
  if (p.status !== "paid" || p.paid_amount_awg == null) return null;
  return r2(p.paid_amount_awg - (feeAwg(p) ?? 0));
}

/** The part of the price the client still has to pay, for a pending payment. */
export const pendingAmount = (p: IptvPayment): number => (p.status === "pending" ? r2(Math.max(0, (p.price_awg ?? 0) - (p.paid_amount_awg ?? 0))) : 0);

/** The payment of the latest period of each subscription. */
export function latestByClient(rows: IptvPayment[]): Map<string, IptvPayment> {
  const out = new Map<string, IptvPayment>();
  for (const p of [...rows].sort((a, b) => a.period_start.localeCompare(b.period_start))) out.set(p.client_id, p);
  return out;
}

export type Earnings = { key: string; collected: number; fees: number; profit: number; count: number };
export type EarningsView = { rows: Earnings[]; total: Earnings; pendingCount: number; pendingAmount: number };

/** Paid periods grouped by the month (or year) they were paid, newest first. Pending money is counted apart and never as made. */
export function earnings(rows: IptvPayment[], by: "month" | "year"): EarningsView {
  const groups = new Map<string, Earnings>();
  const total: Earnings = { key: "total", collected: 0, fees: 0, profit: 0, count: 0 };
  let pendingCount = 0, pendingSum = 0;
  for (const p of rows) {
    if (p.status === "pending") { pendingCount++; pendingSum = r2(pendingSum + pendingAmount(p)); continue; }
    const profit = profitOf(p);
    if (profit == null || !p.paid_on) continue;
    const key = by === "month" ? p.paid_on.slice(0, 7) : p.paid_on.slice(0, 4);
    const g = groups.get(key) ?? { key, collected: 0, fees: 0, profit: 0, count: 0 };
    const fee = feeAwg(p) ?? 0;
    for (const t of [g, total]) { t.collected = r2(t.collected + (p.paid_amount_awg ?? 0)); t.fees = r2(t.fees + fee); t.profit = r2(t.profit + profit); t.count++; }
    groups.set(key, g);
  }
  return { rows: [...groups.values()].sort((a, b) => b.key.localeCompare(a.key)), total, pendingCount, pendingAmount: pendingSum };
}

/** Pending payments that are due a reminder: never reminded, or the last one was PENDING_NUDGE_DAYS or more ago. */
export function pendingToNudge(rows: Pick<IptvPayment, "id" | "status" | "nudged_on">[], today: string): string[] {
  return rows.filter((p) => p.status === "pending" && (!p.nudged_on || (Date.parse(today) - Date.parse(p.nudged_on)) / 86400000 >= PENDING_NUDGE_DAYS)).map((p) => p.id);
}

/** What the payment form saves: checks the amounts and fills the paid amount and date when marked paid. */
export type PaymentInput = { price: string; fee: string; rate: string; status: "paid" | "pending"; paidAmount: string; paidOn: string };
export function validatePayment(i: PaymentInput, today: string): { ok: true; value: Omit<IptvPayment, "id" | "client_id" | "period_start" | "period_end"> } | { ok: false; error: string } {
  const field = (s: string): number | null | "bad" => { if (!s.trim()) return null; const n = Number(s.replace(",", ".")); return Number.isFinite(n) && n >= 0 && n < 1e7 ? n : "bad"; };
  const price = field(i.price), fee = field(i.fee), rate = field(i.rate), paid = field(i.paidAmount);
  if (price === "bad") return { ok: false, error: "The price must be a number, 0 or more." };
  if (fee === "bad") return { ok: false, error: "The provider fee must be a number, 0 or more." };
  if (rate === "bad" || rate === 0) return { ok: false, error: "The rate must be a number above 0, for example 1.79." };
  if (paid === "bad") return { ok: false, error: "The amount paid must be a number, 0 or more." };
  const paidAmount = i.status === "paid" ? (paid ?? price) : paid;
  const paidOn = i.status === "paid" ? (/^\d{4}-\d{2}-\d{2}$/.test(i.paidOn) ? i.paidOn : today) : null;
  if (paidOn && paidOn > today) return { ok: false, error: "The paid date cannot be in the future." };
  return { ok: true, value: { price_awg: price, fee_usd: fee, rate: fee != null ? (rate ?? DEFAULT_RATE) : rate, status: i.status, paid_amount_awg: paidAmount, paid_on: paidOn } };
}
