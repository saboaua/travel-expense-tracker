import { fmtDays } from "@/lib/leave/days";
import { shortDate } from "@/lib/holidays/format";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => Number(iso.slice(8, 10));
const month = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1];
const plural = (n: number, one: string, many = `${one}s`) => `${fmtDays(n)} ${n === 1 ? one : many}`;

/** "28 to 31 Dec, 4 days" for a range, "Mon 28 Dec, 1 day" for one day. */
export function nextOffText(next: { from: string; to: string; days: number }): string {
  if (next.from === next.to) return `${shortDate(next.from)}, ${plural(next.days, "day")}`;
  const sameMonth = next.from.slice(0, 7) === next.to.slice(0, 7);
  const range = sameMonth ? `${day(next.from)} to ${day(next.to)} ${month(next.to)}` : `${day(next.from)} ${month(next.from)} to ${day(next.to)} ${month(next.to)}`;
  return `${range}, ${plural(next.days, "day")}`;
}

/** Who is away today, in a few words. */
export function awayText(names: string[]): string {
  if (names.length === 0) return "No one is away today";
  if (names.length === 1) return `${names[0]} is away today`;
  return `${names.length} people are away today`;
}

export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

/** How much of the year's days are used, as a percentage from 0 to 100 for the bar. */
export const usedShare = (used: number, total: number) => (total > 0 ? Math.max(0, Math.min(100, Math.round((used / total) * 100))) : 0);

/** A person's first name for the subtitle: the first name on the profile, otherwise the start of the email. */
export function firstNameOf(m: { email: string; first_name?: string | null; profile_first?: string | null }): string {
  const f = (m.profile_first ?? "").trim() || (m.first_name ?? "").trim();
  if (f) return f;
  const e = m.email.split("@")[0] ?? "";
  return e ? e[0]!.toUpperCase() + e.slice(1) : "";
}

/** "Morning", "Afternoon" or nothing for a full day. */
export const partWord = (part: "full" | "am" | "pm" | undefined) => (part === "am" ? "Morning" : part === "pm" ? "Afternoon" : "");
