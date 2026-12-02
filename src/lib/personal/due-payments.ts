/**
 * Everything you have to pay in the next 30 days, in one list: utility bills not paid yet (late ones too), fixed costs
 * (mortgage, loans, insurance, plates, card) and subscriptions about to renew. Pure functions, so they are unit-tested.
 * Reminders are not payments and are not here.
 */
import { costName, inRange, monthlyAmount, nextYearly, type FixedCost } from "@/lib/personal/fixed-costs";
import { convert, dominantCurrency, round2, type BudgetCurrency } from "@/lib/personal/money";
import { dueBills, kindLabel, shiftMonth, type BillRow } from "@/lib/personal/utilities";
import { myShare, nextDue, type Sub } from "@/lib/subscriptions";

export type DueItem = {
  id: string;
  source: "utility" | "fixed" | "subscription";
  title: string;
  /** What it is, in a few words (the type and how often) */
  note: string;
  /** YYYY-MM-DD */ date: string;
  /** Whole days from today; negative when late */ days: number;
  amount: number; currency: string;
  /** The utility's kind, for its icon */ kind?: string;
  /** Only utility bills can be marked paid here */ bill?: BillRow;
  href: string;
};
export type DueGroup = "overdue" | "week" | "later";

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
const pad = (n: number) => String(n).padStart(2, "0");

export const dueGroup = (days: number): DueGroup => (days < 0 ? "overdue" : days <= 7 ? "week" : "later");

/** "4 days late", "Today", "Tomorrow", "In 6 days" */
export function dueWords(days: number): string {
  if (days < 0) return `${-days} ${-days === 1 ? "day" : "days"} late`;
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

/** The next date a monthly payment falls on: this month if its day has not passed, else next month. Null when it has ended. */
function nextMonthly(c: FixedCost, today: string): string | null {
  const day = c.day ?? 1;
  for (const m of [`${today.slice(0, 7)}-01`, shiftMonth(`${today.slice(0, 7)}-01`, 1)]) {
    const date = `${m.slice(0, 7)}-${pad(day)}`;
    if (date >= today && inRange(c, m)) return date;
  }
  return null;
}

export function duePayments(input: { bills: BillRow[]; costs: FixedCost[]; subs: Sub[]; today: string; windowDays?: number }): DueItem[] {
  const { today, windowDays = 30 } = input;
  const out: DueItem[] = [];

  for (const b of dueBills(input.bills)) {
    if (!b.due_date) continue;
    const days = daysBetween(today, b.due_date);
    if (days > windowDays) continue;
    out.push({ id: `bill:${b.id}`, source: "utility", title: b.provider?.trim() || kindLabel(b.kind), note: b.provider?.trim() ? kindLabel(b.kind) : "Utility bill", date: b.due_date, days, amount: Number(b.amount) || 0, currency: b.currency, kind: b.kind, bill: b, href: "/personal/utilities" });
  }

  for (const c of input.costs) {
    if (!c.active || c.amount <= 0) continue;
    let date: string | null = null; let amount = c.schedule === "monthly" ? monthlyAmount(c) : c.amount; let note = "";
    if (c.schedule === "monthly") { date = nextMonthly(c, today); note = "Every month"; }
    else if (c.schedule === "yearly" || c.schedule === "twice_yearly") { const n = nextYearly(c, today); date = n?.date ?? null; amount = n?.amount ?? c.amount; note = c.schedule === "yearly" ? "Yearly" : "Twice a year"; }
    if (!date) continue;
    const days = daysBetween(today, date);
    if (days < 0 || days > windowDays) continue;
    out.push({ id: `fixed:${c.kind}`, source: "fixed", title: costName(c), note, date, days, amount, currency: c.currency, href: "/personal/fixed" });
  }

  for (const s of input.subs) {
    if (s.status !== "active") continue;
    const date = nextDue(s, today);
    const days = daysBetween(today, date);
    if (days < 0 || days > windowDays) continue;
    out.push({ id: `sub:${s.id}`, source: "subscription", title: s.name, note: "Subscription", date, days, amount: myShare(s), currency: s.currency, href: "/personal/subscriptions" });
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

/** What is late and what is due in all, in one currency (the one most of the items use). */
export function dueTotals(items: DueItem[]): { currency: BudgetCurrency; overdue: number; all: number; mixed: boolean } {
  const currency = dominantCurrency(items);
  let overdue = 0, all = 0, mixed = false;
  for (const i of items) {
    const v = convert(i.amount, i.currency, currency);
    if (v == null) { mixed = true; continue; }
    all += v;
    if (i.days < 0) overdue += v;
  }
  return { currency, overdue: round2(overdue), all: round2(all), mixed };
}
