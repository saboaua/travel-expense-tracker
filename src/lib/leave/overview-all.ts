/** Overview, "All employees" (owner and HR): the year's days for each person, and everyone's time off in one log. Pure, so the screen and the tests share it. */
import { balanceOf, type LedgerLine } from "@/lib/leave/allowance";
import { eachDay, isWeekend, type DayPart } from "@/lib/leave/days";
import type { Role } from "@/lib/leave/permissions";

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
