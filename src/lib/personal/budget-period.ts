/**
 * The budget period: the calendar month (default), or a period that starts on your payday.
 * A period is named after the month it pays for: with payday on the 24th and "pays for the next month", 24 Nov to 23 Dec is "December".
 * Budgets saved for one month ("Only December") belong to that name, so they keep working. Pure functions, unit-tested.
 */

export type PeriodRule =
  | { mode: "calendar" }
  /** day: 1 to 28, or 0 for the last day of the month. pays: which month the period is named after */
  | { mode: "payday"; day: number; pays: "same" | "next" };

export type Period = {
  /** the month it is named after, YYYY-MM-01 */ month: string;
  /** first day, YYYY-MM-DD */ start: string;
  /** last day, YYYY-MM-DD */ end: string;
  days: number;
};

export const CALENDAR: PeriodRule = { mode: "calendar" };

const pad = (n: number) => String(n).padStart(2, "0");
const dim = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Move a first-of-month date by n months (may be negative). */
export function shiftMonth(month: string, n: number): string {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)) - 1 + n;
  return `${y + Math.floor(m / 12)}-${pad((((m % 12) + 12) % 12) + 1)}-01`;
}

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
}

/** Reads a saved row; anything odd falls back to the calendar month. */
export function readPeriodRule(r: { mode?: unknown; start_day?: unknown; pays_for?: unknown } | null | undefined): PeriodRule {
  if (!r || r.mode !== "payday") return CALENDAR;
  const n = Math.round(Number(r.start_day));
  const day = Number.isFinite(n) ? Math.min(28, Math.max(0, n)) : 1;
  return { mode: "payday", day, pays: r.pays_for === "same" ? "same" : "next" };
}

/** The date the period that starts in this month begins on. */
function startIn(month: string, day: number): string {
  const last = dim(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
  return `${month.slice(0, 8)}${pad(day === 0 ? last : Math.min(day, last))}`;
}

/** The period named after a month (YYYY-MM-01). */
export function periodOf(rule: PeriodRule, month: string): Period {
  const m = `${month.slice(0, 7)}-01`;
  if (rule.mode === "calendar") {
    const end = `${m.slice(0, 8)}${pad(dim(Number(m.slice(0, 4)), Number(m.slice(5, 7))))}`;
    return { month: m, start: m, end, days: Number(end.slice(8, 10)) };
  }
  const first = rule.pays === "next" ? shiftMonth(m, -1) : m;
  const start = startIn(first, rule.day);
  const end = addDays(startIn(shiftMonth(first, 1), rule.day), -1);
  return { month: m, start, end, days: daysBetween(start, end) + 1 };
}

/** The period a date falls in. */
export function periodFor(rule: PeriodRule, date: string): Period {
  const base = `${date.slice(0, 7)}-01`;
  if (rule.mode === "calendar") return periodOf(rule, base);
  for (const n of [0, 1, -1, 2]) {
    const p = periodOf(rule, shiftMonth(base, n));
    if (date >= p.start && date <= p.end) return p;
  }
  return periodOf(rule, base);
}

export const previousPeriod = (rule: PeriodRule, p: Period): Period => periodOf(rule, shiftMonth(p.month, -1));
export const nextPeriod = (rule: PeriodRule, p: Period): Period => periodOf(rule, shiftMonth(p.month, 1));

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const short = (iso: string) => `${Number(iso.slice(8, 10))} ${MON[Number(iso.slice(5, 7)) - 1]}`;

/** "24 Nov to 23 Dec" */
export const periodDates = (p: Period) => `${short(p.start)} to ${short(p.end)}`;
/** "December" */
export const periodName = (p: Period) => MONTH[Number(p.month.slice(5, 7)) - 1];

/** "Next payday in 17 days", "Next payday tomorrow", "New period starts today" (only for a payday period). */
export function nextPaydayWords(p: Period, today: string): string {
  const days = daysBetween(today, addDays(p.end, 1));
  if (days <= 0) return "New period started";
  if (days === 1) return "Next payday tomorrow";
  return `Next payday in ${days} days`;
}

/** The day before a new period starts: the phone alert's moment. */
export const isLastDayOfPeriod = (p: Period, today: string) => today === p.end;

export function ruleSummary(rule: PeriodRule, today: string): string {
  if (rule.mode === "calendar") return "Your budget runs from the 1st to the last day of each month.";
  const p = periodFor(rule, today);
  return `Your ${periodName(p)} budget runs from ${periodDates(p)}.`;
}
