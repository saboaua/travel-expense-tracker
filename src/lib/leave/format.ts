import { personName, type Nameable } from "@/lib/leave/person";
import { shortDate } from "@/lib/holidays/format";
import type { DayPart } from "@/lib/leave/days";

export const PART_WORD: Record<DayPart, string> = { full: "Whole day", am: "Morning", pm: "Afternoon" };
const SUFFIX: Record<DayPart, string> = { full: "", am: " (morning)", pm: " (afternoon)" };

/** "Mon 5 Mar", "Mon 5 Mar (afternoon) to Fri 9 Mar", "Tue 6 Mar (morning)" */
export function rangeText(from: string, fromPart: DayPart, to: string, toPart: DayPart): string {
  if (from === to) return `${shortDate(from)}${SUFFIX[fromPart === "full" ? toPart : fromPart]}`;
  return `${shortDate(from)}${SUFFIX[fromPart]} to ${shortDate(to)}${SUFFIX[toPart]}`;
}

export const STATUS_WORD = { pending: "Waiting", approved: "Approved", declined: "Declined", cancelled: "Cancelled" } as const;

/** Name to show for someone: the part of their email before the @, capitalised. */
export const nameOf = (email: string | undefined | null) => { const n = (email ?? "").split("@")[0]; return n ? n[0].toUpperCase() + n.slice(1) : "Someone"; };

/** The full name of a member by id (first and last name when set, otherwise their email), for lists. */
export const memberName = (members: readonly (Nameable & { id: string })[], id: string): string => {
  const m = members.find((x) => x.id === id);
  return m ? personName(m) : "Someone";
};
