/** The work schedule: shifts for each person, at the office, from home or on a job site. Pure functions, unit-tested. */
import { addDaysISO } from "@/lib/utils";

export type ShiftKind = "office" | "remote" | "site";
export const SHIFT_KINDS: readonly { id: ShiftKind; label: string; hint: string; placeLabel: string }[] = [
  { id: "office", label: "Office", hint: "At the office", placeLabel: "Office or room" },
  { id: "remote", label: "Remote", hint: "Working from home", placeLabel: "Where (optional)" },
  { id: "site", label: "Job site", hint: "Off site, like a construction project", placeLabel: "Site or project name" },
];
export const kindLabel = (k: ShiftKind) => SHIFT_KINDS.find((x) => x.id === k)?.label ?? "Office";

export type Shift = { id: string; org_id: string; member_id: string; shift_date: string; start_time: string; end_time: string; kind: ShiftKind; place: string | null; address: string | null; notes: string | null; published: boolean };
export const SHIFT_COLS = "id, org_id, member_id, shift_date, start_time, end_time, kind, place, address, notes, published";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}(:\d{2})?$/;
export const hhmm = (t: string) => t.slice(0, 5);
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** The Monday of the week a date is in. */
export function weekStart(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDaysISO(date, -((dow + 6) % 7));
}
export const weekDays = (start: string): string[] => Array.from({ length: 7 }, (_, i) => addDaysISO(start, i));

/** Hours in a shift. An end earlier than the start means it runs past midnight. */
export function shiftHours(start: string, end: string): number {
  const a = minutes(start), b = minutes(end);
  const m = b > a ? b - a : b + 1440 - a;
  return Math.round((m / 60) * 100) / 100;
}
/** "8:00 – 16:30" */
export const timeRange = (s: Pick<Shift, "start_time" | "end_time">) => `${hhmm(s.start_time).replace(/^0/, "")} – ${hhmm(s.end_time).replace(/^0/, "")}`;
export const hoursText = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(1)} h`;

export type ShiftInput = { member_id: string; shift_date: string; start_time: string; end_time: string; kind: ShiftKind; place: string; address: string; notes: string };

/** Checks a form; returns the sentence that says what to fix, or null. */
export function validateShift(v: ShiftInput): string | null {
  if (!v.member_id) return "Choose who works this shift.";
  if (!ISO.test(v.shift_date)) return "Pick the date.";
  if (!TIME.test(v.start_time) || !TIME.test(v.end_time)) return "Enter a start and an end time.";
  if (v.start_time.slice(0, 5) === v.end_time.slice(0, 5)) return "The start and the end can't be the same time.";
  if (shiftHours(v.start_time, v.end_time) > 16) return "A shift can be up to 16 hours.";
  if (v.kind === "site" && !v.place.trim()) return "Enter the site or project name.";
  return null;
}
/** What is saved: trimmed, empty text as null. */
export function shiftRow(v: ShiftInput) {
  const t = (s: string, n: number) => { const x = s.replace(/\s+/g, " ").trim().slice(0, n); return x || null; };
  return { member_id: v.member_id, shift_date: v.shift_date, start_time: v.start_time.slice(0, 5), end_time: v.end_time.slice(0, 5), kind: v.kind, place: t(v.place, 120), address: v.kind === "site" ? t(v.address, 200) : null, notes: t(v.notes, 500) };
}

/** Do two shifts on the same day overlap? An overnight shift runs to the end of the day for this check. */
export function overlaps(a: Pick<Shift, "start_time" | "end_time">, b: Pick<Shift, "start_time" | "end_time">): boolean {
  const end = (s: Pick<Shift, "start_time" | "end_time">) => (minutes(s.end_time) > minutes(s.start_time) ? minutes(s.end_time) : 1440);
  return minutes(a.start_time) < end(b) && minutes(b.start_time) < end(a);
}
/** Another shift of the same person that overlaps this one (not counting itself). */
export function clashWith(shifts: readonly Shift[], v: Pick<ShiftInput, "member_id" | "shift_date" | "start_time" | "end_time">, selfId?: string): Shift | null {
  return shifts.find((s) => s.id !== selfId && s.member_id === v.member_id && s.shift_date === v.shift_date && overlaps(s, v)) ?? null;
}

export type OffKind = "vacation" | "sick" | "away";
/** Who is off on which day, from the team calendar: approved vacation, sick leave, or "away" (what people who may not see the reason are told). Waiting requests are not days off yet. */
export function offMap(rows: readonly { member_id: string; from_date: string; to_date: string; kind: OffKind; status?: string }[]): Map<string, Map<string, OffKind>> {
  const out = new Map<string, Map<string, OffKind>>();
  for (const r of rows) {
    if (r.status === "pending") continue;
    const days = out.get(r.member_id) ?? new Map<string, OffKind>();
    for (let d = r.from_date, n = 0; d <= r.to_date && n < 400; d = addDaysISO(d, 1), n++) days.set(d, r.kind);
    out.set(r.member_id, days);
  }
  return out;
}
export const OFF_LABEL: Record<OffKind, string> = { vacation: "Vacation", sick: "Sick", away: "Away" };

/** Only owners, HR and approvers (the managers) change the schedule; everyone else reads it. */
export const canEditSchedule = (role: string | undefined) => role === "owner" || role === "hr" || role === "approver";

/** Shifts of one day, earliest first. */
export const dayShifts = <T extends Pick<Shift, "shift_date" | "start_time">>(shifts: readonly T[], date: string): T[] => shifts.filter((s) => s.shift_date === date).sort((a, b) => (a.start_time < b.start_time ? -1 : a.start_time > b.start_time ? 1 : 0));

/** Hours of each person over the shifts given. */
export function weekHours(shifts: readonly Shift[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of shifts) m.set(s.member_id, Math.round(((m.get(s.member_id) ?? 0) + shiftHours(s.start_time, s.end_time)) * 100) / 100);
  return m;
}
export const unpublishedCount = (shifts: readonly Shift[]) => shifts.filter((s) => !s.published).length;

/** What the dashboard shows one person: their shifts today, their next ones, and how many people work today. Only the shifts given are used (the published ones, for an employee). */
export function myGlance<T extends Pick<Shift, "member_id" | "shift_date" | "start_time" | "end_time">>(shifts: readonly T[], memberId: string, today: string, now: string, limit = 3) {
  const mine = shifts.filter((s) => s.member_id === memberId).sort((a, b) => (a.shift_date + a.start_time < b.shift_date + b.start_time ? -1 : 1));
  const todays = mine.filter((s) => s.shift_date === today);
  // a shift that ended earlier today is done: it is not "next"
  const next = mine.filter((s) => s.shift_date > today).slice(0, limit);
  const working = new Set(shifts.filter((s) => s.shift_date === today).map((s) => s.member_id)).size;
  const ended = (s: T) => s.end_time > s.start_time && s.end_time.slice(0, 5) <= now;
  return { today: todays, next, working, allDone: todays.length > 0 && todays.every(ended) };
}

/** What kind of work the week holds, in a word: one place, Hybrid for office and remote, or Mixed. */
export function scheduleMix(shifts: readonly Pick<Shift, "kind">[]): { title: string; text: string } {
  const kinds = SHIFT_KINDS.filter((k) => shifts.some((s) => s.kind === k.id));
  if (kinds.length === 0) return { title: "Not planned", text: "No shifts this week" };
  const text = kinds.map((k) => k.label).join(" · ");
  if (kinds.length === 1) return { title: kinds[0].label, text: kinds[0].hint };
  const ids = kinds.map((k) => k.id).join();
  return { title: ids === "office,remote" ? "Hybrid" : "Mixed", text };
}

/** Short names for the schedule strip. */
export const KIND_SHORT: Record<ShiftKind, string> = { office: "Office", remote: "Remote", site: "On-site" };

/**
 * What the dashboard card shows one person: the next shift still ahead (later today counts, one that has ended does not), the hours of that shift's week,
 * and the next five days from today with their shifts. Only the shifts given are used (the published ones, for an employee).
 */
export function myUpcoming<T extends Shift>(shifts: readonly T[], memberId: string, today: string, now: string, days = 5) {
  const mine = shifts.filter((s) => s.member_id === memberId).sort((a, b) => (a.shift_date + a.start_time < b.shift_date + b.start_time ? -1 : 1));
  const ahead = (s: T) => s.shift_date > today || (s.shift_date === today && (s.end_time <= s.start_time || s.end_time.slice(0, 5) > now));
  const next = mine.find(ahead) ?? null;
  const ws = next ? weekStart(next.shift_date) : null;
  const weekHrs = ws ? Math.round(mine.filter((s) => s.shift_date >= ws && s.shift_date <= addDaysISO(ws, 6)).reduce((h, s) => h + shiftHours(s.start_time, s.end_time), 0) * 100) / 100 : 0;
  const strip = Array.from({ length: days }, (_, i) => { const date = addDaysISO(today, i); return { date, shifts: mine.filter((s) => s.shift_date === date) }; });
  return { next, weekHrs, strip, assigned: strip.reduce((n, d) => n + d.shifts.length, 0) };
}
