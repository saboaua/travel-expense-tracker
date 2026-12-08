import { personName, type Nameable } from "@/lib/leave/person";
import { shortDate } from "@/lib/holidays/format";
import type { DayPart } from "@/lib/leave/days";

export const PART_WORD: Record<DayPart, string> = { full: "Whole day", am: "Morning", pm: "Afternoon" };
const SUFFIX: Record<DayPart, string> = { full: "", am: " (morning)", pm: " (afternoon)" };

const MID_WORD: Record<DayPart, string> = { full: "", am: "morning", pm: "afternoon" };

/**
 * "Mon 5 Mar", "Mon 5 Mar (afternoon) to Fri 9 Mar", "Tue 6 Mar (morning)".
 * With a part for the days in between on a request of three or more days: "Wed 16 Dec (afternoon) to Wed 23 Dec (afternoon) (every afternoon)",
 * or "(afternoons in between)" when the two ends are something else.
 */
export function rangeText(from: string, fromPart: DayPart, to: string, toPart: DayPart, midPart: DayPart = "full"): string {
  if (from === to) return `${shortDate(from)}${SUFFIX[fromPart === "full" ? toPart : fromPart]}`;
  const base = `${shortDate(from)}${SUFFIX[fromPart]} to ${shortDate(to)}${SUFFIX[toPart]}`;
  const between = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) >= 2 * 86_400_000;
  if (!between || midPart === "full") return base;
  return `${base} (${fromPart === midPart && toPart === midPart ? `every ${MID_WORD[midPart]}` : `${MID_WORD[midPart]}s in between`})`;
}

export const STATUS_WORD = { pending: "Waiting", approved: "Approved", declined: "Declined", cancelled: "Cancelled" } as const;

/** Name to show for someone: the part of their email before the @, capitalised. */
export const nameOf = (email: string | undefined | null) => { const n = (email ?? "").split("@")[0]; return n ? n[0].toUpperCase() + n.slice(1) : "Someone"; };

/** The full name of a member by id (first and last name when set, otherwise their email), for lists. */
export const memberName = (members: readonly (Nameable & { id: string })[], id: string): string => {
  const m = members.find((x) => x.id === id);
  return m ? personName(m) : "Someone";
};
