/**
 * Shared costs between household members: grocery cost sharing plus the mortgage/loan partner share, month by month.
 * Pure rules (the database only stores amounts, payments and "sent" marks). The wording is deliberately neutral: no "owe", no debt.
 */
import { round2 } from "@/lib/personal/money";

export type Net = { month: string; user_id: string; currency: string; net: number };
export type Payment = { id: string; month: string; currency: string; from_user: string; to_user: string; amount: number; paid_on: string; note?: string | null };
export type SentMark = { month: string; currency: string; user_id: string };
export type Ledger = { household_id: string; nets: Net[]; payments: Payment[]; sent: SentMark[]; settled: string[] };
export type MonthStatus = "in_progress" | "waiting" | "part" | "received";
export type FollowUp = "weekly" | "biweekly" | "never";

export const FOLLOW_UPS: { id: FollowUp; label: string; days: number | null }[] = [
  { id: "weekly", label: "Weekly", days: 7 }, { id: "biweekly", label: "Every 2 weeks", days: 14 }, { id: "never", label: "Never", days: null },
];
export const isFollowUp = (v: unknown): v is FollowUp => FOLLOW_UPS.some((f) => f.id === v);

export type LedgerMonth = {
  month: string; currency: string; status: MonthStatus;
  /** what each person still has to receive (+) or send (-) after payments; zero everywhere when received */
  remaining: Record<string, number>;
  /** the month's full amount to be received, before payments (the sum of everyone's positive net) */
  total: number; received: number; left: number;
  /** people who marked their share as sent */
  sent: string[];
  payments: Payment[];
};

const monthOf = (iso: string) => `${iso.slice(0, 7)}-01`;
const EPS = 0.005;

/** Reads what household_ledger() returns. Anything odd counts as "no ledger". */
export function readLedger(raw: unknown): Ledger | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.household_id !== "string") return null;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    household_id: o.household_id,
    nets: list(o.nets).map((n) => ({ month: s(n.month), user_id: s(n.user_id), currency: s(n.currency), net: Number(n.net) })).filter((n) => n.month && n.user_id && Number.isFinite(n.net)),
    payments: list(o.payments).map((p) => ({ id: s(p.id), month: s(p.month), currency: s(p.currency), from_user: s(p.from_user), to_user: s(p.to_user), amount: Number(p.amount), paid_on: s(p.paid_on), note: typeof p.note === "string" ? p.note : null })).filter((p) => p.id && Number.isFinite(p.amount)),
    sent: list(o.sent).map((m) => ({ month: s(m.month), currency: s(m.currency), user_id: s(m.user_id) })),
    settled: Array.isArray(o.settled) ? (o.settled as unknown[]).filter((x): x is string => typeof x === "string").map(monthOf) : [],
  };
}

/** One entry per month and currency that has something to share, newest first. The running month is "in progress": its total can still change. */
export function ledgerMonths(l: Ledger, today: string): LedgerMonth[] {
  const thisMonth = monthOf(today);
  const keys = new Map<string, Net[]>();
  for (const n of l.nets) keys.set(`${n.month}|${n.currency}`, [...(keys.get(`${n.month}|${n.currency}`) ?? []), n]);
  const out: LedgerMonth[] = [];
  for (const [key, nets] of keys) {
    const [month, currency] = key.split("|");
    const payments = l.payments.filter((p) => p.month === month && p.currency === currency);
    const remaining: Record<string, number> = {};
    for (const n of nets) remaining[n.user_id] = (remaining[n.user_id] ?? 0) + n.net;
    for (const p of payments) {
      remaining[p.from_user] = (remaining[p.from_user] ?? 0) + p.amount; // the sender is closer to even
      remaining[p.to_user] = (remaining[p.to_user] ?? 0) - p.amount;
    }
    for (const u of Object.keys(remaining)) remaining[u] = round2(remaining[u]);
    const total = round2(nets.filter((n) => n.net > 0).reduce((a, n) => a + n.net, 0));
    const left = round2(Object.values(remaining).filter((v) => v > EPS).reduce((a, v) => a + v, 0));
    const received = round2(Math.max(0, total - left));
    const settled = l.settled.includes(month);
    const status: MonthStatus = month >= thisMonth ? "in_progress" : settled || left < EPS ? "received" : received > EPS ? "part" : "waiting";
    out.push({ month, currency, status, remaining: settled ? Object.fromEntries(Object.keys(remaining).map((u) => [u, 0])) : remaining, total, received: settled ? total : received, left: settled ? 0 : left, sent: l.sent.filter((m) => m.month === month && m.currency === currency).map((m) => m.user_id), payments });
  }
  return out.sort((a, b) => b.month.localeCompare(a.month) || a.currency.localeCompare(b.currency));
}

/** Closed months that still have something to receive, oldest first (a payment fills these in this order). */
export const openMonths = (months: LedgerMonth[]) => months.filter((m) => m.status === "waiting" || m.status === "part").sort((a, b) => a.month.localeCompare(b.month));

/** What I still have to receive (+) or send (-) over all closed months, per currency. */
export function myTotals(months: LedgerMonth[], me: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of openMonths(months)) out[m.currency] = round2((out[m.currency] ?? 0) + (m.remaining[me] ?? 0));
  return out;
}

/** Spread a payment over the open months, oldest first. Anything left over is returned as `extra` and lands on the last month. */
export function allocate(amount: number, months: { month: string; currency: string; due: number }[]): { month: string; currency: string; amount: number }[] {
  let rest = round2(amount);
  const out: { month: string; currency: string; amount: number }[] = [];
  for (const m of months) {
    if (rest < EPS) break;
    const part = round2(Math.min(rest, Math.max(m.due, 0)));
    if (part >= EPS) { out.push({ month: m.month, currency: m.currency, amount: part }); rest = round2(rest - part); }
  }
  if (rest >= EPS && out.length) out[out.length - 1].amount = round2(out[out.length - 1].amount + rest);
  return out;
}

export const STATUS_LABEL: Record<MonthStatus, string> = { in_progress: "In progress", waiting: "Waiting", part: "Partly received", received: "Received" };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] ?? "";

/** The one-line summary of a month for the person looking at it (neutral wording). */
export function monthLine(m: LedgerMonth, me: string, names: Record<string, string>, fmt: (n: number) => string): string {
  const mine = m.remaining[me] ?? 0;
  const other = Object.entries(m.remaining).find(([u, v]) => u !== me && Math.abs(v) > EPS);
  const who = other ? names[other[0]] ?? "your partner" : "your partner";
  if (m.status === "received") return `All received · ${fmt(m.total)}`;
  if (mine > EPS) return `To receive from ${who}: ${fmt(mine)}`;
  if (mine < -EPS) return `Your share for ${monthName(m.month)}: ${fmt(-mine)}`;
  return m.status === "in_progress" ? "Nothing to share yet" : "All even";
}

// ---- the daily job: reminder entry and follow-ups ----

/** The reminder added to the person who has a share to send. */
export function reminderText(monthIso: string, amount: string, toName: string): { title: string; notes: string } {
  return {
    title: `Send ${toName} your ${monthName(monthIso)} share`.slice(0, 120),
    notes: `Shared costs · ${amount}. Your share of the shared groceries and loan for ${monthName(monthIso)}. Open Household > Shared costs and tap "Mark as sent" once it is on its way.`,
  };
}

/** Whether a follow-up is due: the first one a week after the last note (or the reminder), never when turned off. */
export function followUpDue(last: string | null, today: string, cadence: FollowUp): boolean {
  const days = FOLLOW_UPS.find((f) => f.id === cadence)?.days ?? null;
  if (!days || !last) return false;
  return (Date.parse(today) - Date.parse(last)) / 86400000 >= days;
}

/** The neutral messages (phone and Telegram). Phone alerts never carry an amount: the amount is in the app. */
export type SharedCostNote = { type: "ready" | "nudge" | "sent" | "received" | "remind"; month: string; name: string };
export function sharedCostText(n: SharedCostNote): string {
  const mon = monthName(n.month);
  switch (n.type) {
    case "ready": return `${mon}'s shared costs are ready. Your share is in the app.`;
    case "nudge": return `A friendly note: ${mon}'s share is still to be sent.`;
    case "remind": return `${n.name} sent a friendly note about ${mon}'s share.`;
    case "sent": return `${n.name} marked their ${mon} share as sent.`;
    case "received": return `Thanks, ${n.name} has received your ${mon} share.`;
  }
}
