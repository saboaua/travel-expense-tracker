/** Counting leave days. Pure, so the request form, the server and the tests all use the same arithmetic. Work is in half days (whole numbers), shown as days. */

export type DayPart = "full" | "am" | "pm";
export type DayWhy = "counts" | "weekend" | "holiday" | "closed";
export type DayLine = { date: string; part: DayPart; halves: number; why: DayWhy };

const DAY_MS = 86_400_000;
const utc = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const isIsoDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && iso(utc(v)) === v;
export const isDayPart = (v: unknown): v is DayPart => v === "full" || v === "am" || v === "pm";
export const isWeekend = (date: string) => { const w = new Date(utc(date)).getUTCDay(); return w === 0 || w === 6; };

/** Every date from one day to another, both included. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = utc(from); t <= utc(to); t += DAY_MS) out.push(iso(t));
  return out;
}

/** Are there days strictly between the first and the last (the range spans three or more calendar days)? */
export const hasMiddle = (from: string, to: string) => isIsoDate(from) && isIsoDate(to) && utc(to) - utc(from) >= 2 * DAY_MS;

const halvesOf = (p: DayPart) => (p === "full" ? new Set(["am", "pm"]) : new Set([p]));

/**
 * Can this pair of parts start and end a request? A single day may be any part (two parts of one day must agree unless one is the whole day).
 * On a longer request each end is free: the first day and the last day may each be the whole day, the morning or the afternoon, in any mix.
 * The days between have a part of their own (requestLines' midPart): whole, morning or afternoon.
 */
export function validParts(from: string, fromPart: DayPart, to: string, toPart: DayPart): boolean {
  if (!isIsoDate(from) || !isIsoDate(to) || to < from) return false;
  if (from === to) return fromPart === toPart || toPart === "full" || fromPart === "full";
  return isDayPart(fromPart) && isDayPart(toPart);
}

/**
 * The days of a request and what each one takes off. Weekends and holidays take nothing. A company closed day (or half) was already taken off
 * everyone, so it takes nothing again; the half of a day that is still open counts. The days strictly between the first and the last use midPart.
 */
export function requestLines(from: string, fromPart: DayPart, to: string, toPart: DayPart, holidays: ReadonlySet<string>, closed: ReadonlyMap<string, DayPart>, midPart: DayPart = "full"): DayLine[] {
  const days = eachDay(from, to);
  return days.map((date, i): DayLine => {
    const single = days.length === 1;
    const part: DayPart = single ? (fromPart === "full" ? toPart : fromPart) : i === 0 ? fromPart : i === days.length - 1 ? toPart : midPart;
    if (isWeekend(date)) return { date, part, halves: 0, why: "weekend" };
    if (holidays.has(date)) return { date, part, halves: 0, why: "holiday" };
    const asked = halvesOf(part);
    const shut = closed.has(date) ? halvesOf(closed.get(date)!) : new Set<string>();
    const left = [...asked].filter((h) => !shut.has(h)).length;
    return { date, part, halves: left, why: left === 0 && shut.size ? "closed" : "counts" };
  });
}

export const totalHalves = (lines: readonly DayLine[]) => lines.reduce((n, l) => n + l.halves, 0);
/** Half days as days: 3 halves is 1.5 */
export const halvesToDays = (h: number) => h / 2;
/** Do two parts of one date overlap? Full overlaps everything. */
export const partsOverlap = (a: DayPart, b: DayPart) => a === "full" || b === "full" || a === b;
/** 14.5 -> "14.5", 14 -> "14" */
export const fmtDays = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
