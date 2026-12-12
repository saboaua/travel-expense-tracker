import { hhmm } from "@/lib/schedule/shifts";

/** Repeating visits (Business Pro): a pool every Tuesday, an AC clean every three months. */
export const EVERY: readonly { weeks: number; label: string }[] = [
  { weeks: 1, label: "Every week" }, { weeks: 2, label: "Every 2 weeks" }, { weeks: 3, label: "Every 3 weeks" }, { weeks: 4, label: "Every 4 weeks" },
  { weeks: 6, label: "Every 6 weeks" }, { weeks: 8, label: "Every 2 months" }, { weeks: 13, label: "Every 3 months" },
];
export const everyLabel = (weeks: number) => EVERY.find((e) => e.weeks === weeks)?.label ?? `Every ${weeks} weeks`;

export type JobPlan = { id: string; org_id: string; client_id: string; asset_id: string | null; kind: string; every_weeks: number; start_date: string; end_date: string | null; start_time: string; end_time: string; assigned_member_id: string | null; address: string | null; notes: string | null; active: boolean };
export const PLAN_COLS = "id, org_id, client_id, asset_id, kind, every_weeks, start_date, end_date, start_time, end_time, assigned_member_id, address, notes, active";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** The weekday of a yyyy-mm-dd date (0 = Sunday), the same everywhere because the date has no time zone. */
export const weekdayOf = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
export const weekdayName = (iso: string) => DAYS[weekdayOf(iso)];

export type PlanInput = { client_id: string; asset_id: string; kind: string; every_weeks: number; start_date: string; end_date: string; start_time: string; mins: number; member_id: string; address: string; notes: string };
export function validatePlan(v: PlanInput): string | null {
  if (!v.client_id) return "Choose a client.";
  if (!v.kind) return "Choose the type of visit.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.start_date)) return "Choose the day of the first visit.";
  if (v.end_date && (!/^\d{4}-\d{2}-\d{2}$/.test(v.end_date) || v.end_date < v.start_date)) return "The last day must be after the first visit.";
  if (!v.start_time) return "Choose when the visit starts.";
  if (!EVERY.some((e) => e.weeks === v.every_weeks)) return "Choose how often.";
  if (!(v.mins >= 15)) return "A visit takes at least 15 minutes.";
  return null;
}

/** The plans grouped by weekday, Monday first, each day's visits in time order: the weekly route as the owner thinks of it. */
export function byWeekday(plans: readonly JobPlan[]): { day: number; name: string; plans: JobPlan[] }[] {
  const out: { day: number; name: string; plans: JobPlan[] }[] = [];
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const list = plans.filter((p) => p.active && weekdayOf(p.start_date) === d).sort((a, b) => a.start_time.localeCompare(b.start_time));
    if (list.length) out.push({ day: d, name: DAYS[d], plans: list });
  }
  return out;
}
export const planWhen = (p: Pick<JobPlan, "every_weeks" | "start_date" | "start_time">) => `${everyLabel(p.every_weeks)}, ${weekdayName(p.start_date)} ${hhmm(p.start_time)}`;

/** The first job of the day that is not finished, for the "next stop" card. Jobs must be that day's, in time order. */
export function nextStop<T extends { status: string; start_time: string }>(today: readonly T[]): T | null {
  return [...today].filter((j) => j.status === "scheduled").sort((a, b) => a.start_time.localeCompare(b.start_time))[0] ?? null;
}
