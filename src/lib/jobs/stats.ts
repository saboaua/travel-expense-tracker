import { durationText, minutesBetween, workedMinutes, type Job } from "@/lib/jobs/jobs";
import { typeOf } from "@/lib/jobs/trades";

/** Light analytics for a month: how many jobs were finished and how long they took, by person and by type of job. Pure functions, unit-tested. */
export type Row = { key: string; label: string; jobs: number; timed: number; minutes: number; planned: number };
export type TimeStats = { jobs: number; timed: number; minutes: number; avg: number | null; planned: number | null; byPerson: Row[]; byKind: Row[] };

const plannedOf = (j: Pick<Job, "start_time" | "end_time">) => Math.max(0, minutesBetween(j.start_time.slice(0, 5), j.end_time.slice(0, 5)));

/** The finished jobs of one month (yyyy-mm). A job counts as timed when its person tapped Start; the rest still count as done. */
export function timeStats(jobs: readonly Job[], ym: string, trade: string | null | undefined): TimeStats {
  const done = jobs.filter((j) => j.status === "done" && j.job_date.startsWith(ym));
  const people = new Map<string, Row>(), kinds = new Map<string, Row>();
  const bump = (m: Map<string, Row>, key: string, label: string, j: Job, mins: number | null) => {
    const r = m.get(key) ?? { key, label, jobs: 0, timed: 0, minutes: 0, planned: 0 };
    r.jobs++;
    if (mins != null) { r.timed++; r.minutes += mins; r.planned += plannedOf(j); }
    m.set(key, r);
  };
  let timed = 0, minutes = 0, planned = 0;
  for (const j of done) {
    const mins = workedMinutes(j.started_at, j.done_at);
    if (mins != null) { timed++; minutes += mins; planned += plannedOf(j); }
    bump(people, j.member_id ?? "none", j.who ?? "Not assigned", j, mins);
    bump(kinds, j.kind, typeOf(trade, j.kind).label, j, mins);
  }
  const sort = (m: Map<string, Row>) => [...m.values()].sort((a, b) => b.jobs - a.jobs || a.label.localeCompare(b.label));
  return { jobs: done.length, timed, minutes, avg: timed ? Math.round(minutes / timed) : null, planned: timed ? Math.round(planned / timed) : null, byPerson: sort(people), byKind: sort(kinds) };
}
export const avgOf = (r: Pick<Row, "timed" | "minutes">): number | null => (r.timed ? Math.round(r.minutes / r.timed) : null);
/** "12 min longer than planned" / "5 min quicker" / "as planned", for an average against its plan. */
export function againstPlan(avg: number | null, planned: number | null): string {
  if (avg == null || planned == null) return "";
  const d = avg - planned;
  return Math.abs(d) < 3 ? "as planned" : d > 0 ? `${durationText(d)} longer than planned` : `${durationText(-d)} quicker than planned`;
}
