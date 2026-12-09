/** Overview, "All employees" (owner and HR): the year's days for each person, and everyone's time off in one log. Pure, so the screen and the tests share it. */
import { balanceOf, type LedgerLine } from "@/lib/leave/allowance";
import { eachDay, fmtDays, isWeekend, type DayPart } from "@/lib/leave/days";
import type { Role } from "@/lib/leave/permissions";
import { todayISO } from "@/lib/utils";

/** Under this share of the year's days left the bar turns amber. */
export const LOW_SHARE = 0.15;

/** Only the owner and HR see everyone. */
export const seesEveryone = (role: Role | undefined): boolean => role === "owner" || role === "hr";

export type BalanceTone = "good" | "warn" | "bad";
export type EmployeeBalance = { left: number; total: number; taken: number; /** 0 to 100, how much of the year's days are left */ share: number; tone: BalanceTone };

/** One person's year: days left of everything added this year (the same pool the bar on My overview uses), days taken, the bar and its tone. Over-used is a full red bar. */
export function employeeBalance(lines: readonly LedgerLine[]): EmployeeBalance {
  const b = balanceOf(lines);
  const total = Math.max(0, b.left + b.taken + b.closed);
  if (b.left < 0) return { left: b.left, total, taken: b.taken, share: 100, tone: "bad" };
  const frac = total > 0 ? Math.min(1, b.left / total) : 0;
  return { left: b.left, total, taken: b.taken, share: frac * 100, tone: frac < LOW_SHARE ? "warn" : "good" };
}

/** The bar scale never ends under this many days, so short bars stay comparable from week to week. */
export const MIN_SCALE = 25;

/** The business's local date (YYYY-MM-DD) in the org time zone; the fallback when the zone is missing or not a real one. */
export function businessToday(timeZone: string | null | undefined, fallback: string, now: Date = new Date()): string {
  if (!timeZone) return fallback;
  try { return todayISO(timeZone, now); } catch { return fallback; }
}

/** Where the year is on the way to the Dec 31 cutoff: "quiet" is Jan to Sep (more than 3 months left, no alert), then yellow, orange and red; "none" for a year that is not the current one. */
export type AlertStage = "none" | "quiet" | "oct" | "nov" | "dec";
/** The stage for a date. `today` is the business's local date (YYYY-MM-DD, from the org time zone) and `year` the viewed year: stages only apply to the current calendar year. */
export function alertStage(today: string, year: number): AlertStage {
  if (Number(today.slice(0, 4)) !== year) return "none";
  const month = Number(today.slice(5, 7));
  return month >= 12 ? "dec" : month === 11 ? "nov" : month === 10 ? "oct" : "quiet";
}
/** "2 mos left" and so on, for the card's help line; empty when there is no countdown. */
export const STAGE_LEFT: Record<AlertStage, string> = { none: "", quiet: "more than 3 mos left", oct: "3 mos left", nov: "2 mos left", dec: "last weeks" };

/** Days to take to be back at the limit: days left minus the limit, never below 0. Approved time is already out of `left`; waiting requests are not. */
export const daysToTake = (left: number, limit: number): number => Math.max(0, left - limit);

/** "NP" for "Nestor Pieterez": the first letters of the first and the last name. */
export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  if (w.length === 0) return "?";
  return (w.length === 1 ? w[0].slice(0, 2) : w[0][0] + w[w.length - 1][0]).toUpperCase();
}

/** How a row looks: plain (no limit set), within the limit, quiet (over, but no alert yet), a stage colour, or negative. */
export type RowLevel = "plain" | "within" | "quiet" | "oct" | "nov" | "dec" | "neg";
export type BalanceRow = {
  level: RowLevel; /** days over the limit (0 when within or no limit) */ over: number; /** days to take to be back at the limit, 0 when within */ toTake: number;
  /** the chip text, empty when there is nothing to say */ chip: string;
  /** bar: 0 to 100 of the scale; `base` is the part up to the limit tick, `past` the part beyond it, `tick` the limit's place (null: no limit) */
  base: number; past: number; tick: number | null;
};

/** The bar scale: 25 days, or the highest balance rounded up when it is more. */
export const barScale = (lefts: readonly number[]): number => Math.max(MIN_SCALE, Math.ceil(Math.max(0, ...lefts)));

/** One person's row from the balance the card shows (`left` comes from balanceOf), the org's carry-over limit (null: none), the stage and the bar scale. */
export function balanceRow(left: number, limit: number | null, stage: AlertStage, scale: number): BalanceRow {
  const pct = (d: number) => Math.min(100, Math.max(0, (d / scale) * 100));
  const tick = limit == null ? null : pct(limit);
  if (left < 0) return { level: "neg", over: 0, toTake: 0, chip: `Over by ${fmtDays(-left)}d`, base: 100, past: 0, tick };
  if (limit == null) return { level: "plain", over: 0, toTake: 0, chip: "", base: pct(left), past: 0, tick };
  const over = daysToTake(left, limit);
  if (over === 0) return { level: "within", over, toTake: 0, chip: `Within ${fmtDays(limit)}d`, base: pct(left), past: 0, tick };
  const base = pct(limit), past = pct(left) - base;
  if (stage === "oct" || stage === "nov" || stage === "dec") return { level: stage, over, toTake: over, chip: `Take ${fmtDays(over)}d to reach ${fmtDays(limit)}d`, base, past, tick };
  return { level: "quiet", over, toTake: 0, chip: `${fmtDays(over)}d over ${fmtDays(limit)}d`, base, past, tick };
}

/** The summary line under the card header and the stage that colours it; null when there is no limit or no countdown to talk about. */
export function summaryLine(rows: readonly Pick<BalanceRow, "level" | "over" | "toTake">[], limit: number | null, stage: AlertStage): { text: string; stage: AlertStage } | null {
  if (limit == null || stage === "none") return null;
  const lim = fmtDays(limit);
  const over = rows.filter((r) => r.over > 0);
  const n = over.length, people = `${n} ${n === 1 ? "person" : "people"}`;
  if (stage === "quiet") return { stage, text: n === 0 ? `Nobody is over the ${lim}d carry-over limit` : `${people} ${n === 1 ? "is" : "are"} over the ${lim}d carry-over limit · alerts start in October` };
  const total = over.reduce((t, r) => t + r.toTake, 0);
  return { stage, text: n === 0 ? `Everyone is within the ${lim}d limit` : `${people} must take ${fmtDays(total)}d off in total to be back at ${lim}d by Dec 31` };
}

/** Highest days left first; the same days, by name. */
export function rankByLeft<T extends { left: number; name: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.left - a.left || a.name.localeCompare(b.name));
}

export type LogKind = "vacation" | "sick";
export type LogType = "all" | LogKind | "waiting";
export const LOG_TYPES: readonly LogType[] = ["all", "vacation", "sick", "waiting"];
export const LOG_TYPE_WORD: Record<LogType, string> = { all: "All", vacation: "Vacation", sick: "Sick leave", waiting: "Waiting" };

export type LogRow = {
  id: string; kind: LogKind; member_id: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; mid_part: DayPart; days: number;
  /** Not answered yet: a vacation request waiting for an approver, or a sick report waiting for confirmation */
  waiting: boolean; /** The member who entered it for someone else */ entered_by: string | null; created_at: string;
};
type ReqIn = { id: string; member_id: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; mid_part: DayPart; days: number; status: string; entered_by: string | null; created_at: string };
type SickIn = { id: string; member_id: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; days: number; status: string; created_at: string };

/** Vacation (approved or waiting) and sick leave (confirmed or reported) as one list, newest first. Declined, cancelled and dismissed ones take no days, so they are left out. */
export function buildLog(requests: readonly ReqIn[], sick: readonly SickIn[]): LogRow[] {
  const vac = requests.filter((r) => r.status === "approved" || r.status === "pending").map((r): LogRow => ({ ...r, kind: "vacation", waiting: r.status === "pending" }));
  const sk = sick.filter((r) => r.status === "confirmed" || r.status === "reported").map((r): LogRow => ({ ...r, kind: "sick", mid_part: "full", waiting: r.status === "reported", entered_by: null }));
  // the day it was asked, then the later first day (the same order as the list on Approvals)
  return [...vac, ...sk].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.from_date.localeCompare(a.from_date) || a.id.localeCompare(b.id));
}

const monthOf = (iso: string) => iso.slice(0, 7);
/** Every month (YYYY-MM) a request touches */
export function monthsOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)); `${y}-${String(m).padStart(2, "0")}` <= monthOf(to); m === 12 ? (y++, m = 1) : m++) out.push(`${y}-${String(m).padStart(2, "0")}`);
  return out;
}
/** The months that have time off, plus the current one, newest first */
export function logMonths(rows: readonly LogRow[], today: string): string[] {
  const set = new Set<string>([monthOf(today)]);
  for (const r of rows) for (const m of monthsOf(r.from_date, r.to_date)) set.add(m);
  return [...set].sort().reverse();
}
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-12" -> "December 2026" */
export const monthLabel = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** The rows for one person ("all" = everybody), one month ("all" = any; a request counts in every month it touches) and one type. */
export function filterLog(rows: readonly LogRow[], f: { member: string; month: string; type: LogType }): LogRow[] {
  return rows.filter((r) =>
    (f.member === "all" || r.member_id === f.member)
    && (f.month === "all" || (monthOf(r.from_date) <= f.month && f.month <= monthOf(r.to_date)))
    && (f.type === "all" || (f.type === "waiting" ? r.waiting : r.kind === f.type)));
}

/** Weekdays from the first day to the last, both included (the range a request spans, before holidays) */
export const workingDays = (from: string, to: string): number => eachDay(from, to).filter((d) => !isWeekend(d)).length;
/** "over 6 working days" under the days of a request that spans several days and counts fewer (weekends, holidays or half days take nothing); empty otherwise */
export function spanNote(r: Pick<LogRow, "from_date" | "to_date" | "days">): string {
  if (r.from_date === r.to_date) return "";
  const n = workingDays(r.from_date, r.to_date);
  return n === r.days ? "" : `over ${n} working ${n === 1 ? "day" : "days"}`;
}
