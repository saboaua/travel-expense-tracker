/** Filtering, paging and the Edit / Retract / Move rules for lists of leave requests. Pure, so the screens and the tests share them. The database repeats every rule. */
import type { Role } from "@/lib/leave/permissions";
import { rangeText } from "@/lib/leave/format";
import type { DayPart } from "@/lib/leave/days";

export type RequestStatus = "pending" | "approved" | "declined" | "cancelled";
export type StatusFilter = "all" | RequestStatus;
export const STATUS_FILTERS: readonly StatusFilter[] = ["all", "pending", "approved", "declined", "cancelled"];
export const FILTER_WORD: Record<StatusFilter, string> = { all: "All", pending: "Waiting", approved: "Approved", declined: "Declined", cancelled: "Cancelled" };
export const REQUESTS_PAGE = 15;

type Item = { id: string; member_id: string; status: RequestStatus; from_date: string; created_at: string };

/** Newest request first (the day it was asked), then the later first day. */
export const newestFirst = <T extends Item>(rows: readonly T[]): T[] => [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.from_date.localeCompare(a.from_date) || a.id.localeCompare(b.id));

/** The rows for one person ("all" = everybody) and one status ("all" = every status), newest first. */
export function filterRequests<T extends Item>(rows: readonly T[], status: StatusFilter, memberId: string): T[] {
  return newestFirst(rows.filter((r) => (memberId === "all" || r.member_id === memberId) && (status === "all" || r.status === status)));
}

/** How many there are for each status, for one person or everybody. */
export function countByStatus(rows: readonly Item[], memberId: string): Record<StatusFilter, number> {
  const out: Record<StatusFilter, number> = { all: 0, pending: 0, approved: 0, declined: 0, cancelled: 0 };
  for (const r of rows) if (memberId === "all" || r.member_id === memberId) { out.all++; out[r.status]++; }
  return out;
}

/** The first `pages` pages, and whether there is more to show. */
export function pageOf<T>(rows: readonly T[], pages: number, size = REQUESTS_PAGE): { shown: T[]; more: number } {
  const n = Math.max(1, Math.floor(pages)) * size;
  return { shown: rows.slice(0, n), more: Math.max(0, rows.length - n) };
}

type Actor = { id: string; role: Role };
const isStaff = (a: Actor) => a.role === "owner" || a.role === "hr";

/** Retract an approved request whose first day is today or later: the person who asked, or the owner / HR for anyone (the days go back on the balance). */
export const canRetract = (r: { status: RequestStatus; member_id: string; from_date: string }, me: Actor, today: string): boolean =>
  r.status === "approved" && r.from_date >= today && (isStaff(me) || r.member_id === me.id);

/** Change a request that is still waiting: the person who asked, or the owner / HR for anyone. */
export const canEditWaiting = (r: { status: RequestStatus; member_id: string }, me: Actor): boolean =>
  r.status === "pending" && (isStaff(me) || r.member_id === me.id);

type Ranged = { id: string; status: RequestStatus; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; mid_part?: DayPart; moves_request?: string | null };
const range = (r: Ranged) => rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part ?? "full");

/** The waiting move of an approved request, if it has one (a request has at most one). */
export const openMoveOf = <T extends Ranged>(rows: readonly T[], originalId: string): T | undefined => rows.find((x) => x.moves_request === originalId && x.status === "pending");

/** Move an approved request whose first day is today or later, when it has no move waiting: the person who asked, or the owner / HR for anyone. */
export const canMove = (r: Ranged & { member_id: string }, me: Actor, today: string, rows: readonly Ranged[]): boolean =>
  r.status === "approved" && r.from_date >= today && (isStaff(me) || r.member_id === me.id) && !openMoveOf(rows, r.id);

/** "Move from Wed 4 Mar (afternoon) to Fri 6 Mar (afternoon)" for a waiting move, or null for any other request (or when the original is not in the list). */
export function moveText(r: Ranged, rows: readonly Ranged[]): string | null {
  if (!r.moves_request) return null;
  const from = rows.find((x) => x.id === r.moves_request);
  return from ? `Move from ${range(from)} to ${range(r)}` : null;
}

/** The days a person has left after a move: what they have now, plus the days the original holds, less the days of the new dates. */
export const daysLeftAfterMove = (available: number, originalDays: number, newDays: number): number => available + originalDays - newDays;

/** The days a person's waiting requests will take off their balance. A waiting move swaps dates, so it only counts the days it adds beyond the request it replaces (never less than 0). */
export function waitingNeed(rows: readonly { id: string; member_id: string; status: RequestStatus; days: number; moves_request?: string | null }[], memberId: string): number {
  let need = 0;
  for (const r of rows) {
    if (r.member_id !== memberId || r.status !== "pending") continue;
    const from = r.moves_request ? rows.find((x) => x.id === r.moves_request && x.status === "approved") : undefined;
    need += from ? Math.max(0, r.days - from.days) : r.days;
  }
  return need;
}

/** Who answered and what they said, in one line: "Approved by Ana: enjoy". A cancelled request does not record who cancelled it, so it says only "Cancelled". */
export function answerLine(status: RequestStatus, by: string | null, note: string | null): string {
  if (status === "pending") return "";
  if (status === "cancelled") return "Cancelled";
  const word = status === "approved" ? "Approved" : "Declined";
  return [by ? `${word} by ${by}` : word, note].filter(Boolean).join(": ");
}
