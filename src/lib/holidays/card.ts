import { addDays, weekday } from "@/lib/holidays/rules";

export type Holiday = { id?: string; date: string; name: string };
export type HolidayIcon = "tree" | "gift" | "party" | "mask" | "flag" | "crown" | "hammer" | "cross" | "egg" | "cloud" | "calendar";
export type HolidayEffect = "snow" | "confetti" | "stars" | "none";
export type HolidayTheme = { key: string; icon: HolidayIcon; effect: HolidayEffect };

/** How a holiday looks on the card: an icon, a colour family and a quiet animation. Holidays with no festive side stay calm. */
export function themeOf(name: string): HolidayTheme {
  if (/boxing|second christmas|2nd christmas|st\.? stephen/i.test(name)) return { key: "christmas", icon: "gift", effect: "snow" };
  if (/christmas|noel|navidad/i.test(name)) return { key: "christmas", icon: "tree", effect: "snow" };
  if (/new year/i.test(name)) return { key: "newyear", icon: "party", effect: "confetti" };
  if (/carnival|carnaval/i.test(name)) return { key: "carnival", icon: "mask", effect: "confetti" };
  if (/flag|anthem|independence|national day|republic|freedom|croes|betico|liberation/i.test(name)) return { key: "national", icon: "flag", effect: "stars" };
  if (/king|queen|royal|prince/i.test(name)) return { key: "royal", icon: "crown", effect: "stars" };
  if (/labou?r|workers/i.test(name)) return { key: "labour", icon: "hammer", effect: "none" };
  if (/good friday/i.test(name)) return { key: "faith", icon: "cross", effect: "none" };
  if (/easter/i.test(name)) return { key: "faith", icon: "egg", effect: "none" };
  if (/ascension|pentecost|whit|assumption|epiphany/i.test(name)) return { key: "faith", icon: "cloud", effect: "none" };
  return { key: "plain", icon: "calendar", effect: "none" };
}

/** The holidays from today on, in date order, each once. */
export function upcoming(rows: Holiday[], today: string): Holiday[] {
  const seen = new Set<string>();
  return rows
    .filter((h) => h.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
    .filter((h) => { const k = `${h.date}|${h.name}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export type Countdown = { days: number; hours: number; minutes: number; seconds: number; today: boolean };

/** Time left until a holiday begins, at midnight on this device. On the day itself the timer is done. */
export function countdown(date: string, nowMs: number): Countdown {
  const [y, m, d] = date.split("-").map(Number);
  const left = Math.max(0, Math.floor((new Date(y, m - 1, d).getTime() - nowMs) / 1000));
  return { days: Math.floor(left / 86400), hours: Math.floor((left % 86400) / 3600), minutes: Math.floor((left % 3600) / 60), seconds: left % 60, today: left === 0 };
}

const isOff = (date: string, days: Set<string>) => { const w = weekday(date); return w === 0 || w === 6 || days.has(date); };

/** Days off in a row around a holiday (weekend and other holidays included). Fewer than 3 is no long weekend. */
export function longWeekend(date: string, holidays: Set<string>): number {
  if (!isOff(date, holidays)) return 0;
  let n = 1;
  for (let d = addDays(date, -1); isOff(d, holidays); d = addDays(d, -1)) n++;
  for (let d = addDays(date, 1); isOff(d, holidays); d = addDays(d, 1)) n++;
  return n >= 3 ? n : 0;
}

export type BridgeTip = { from: string; to: string; vacationDays: number; totalDays: number; start: string; end: string };

/**
 * Between two stretches of days off (weekends and holidays), a gap of up to 4 working days: taking just those days gives one long break.
 * The first such gap in the next four months, when it joins at least one holiday and gives 10 days or more in a row.
 */
export function bridgeTip(holidays: Set<string>, today: string): BridgeTip | null {
  const runs: { start: string; end: string; holiday: boolean }[] = [];
  const first = addDays(today, -3);
  for (let i = 0; i <= 125; i++) {
    const d = addDays(first, i);
    if (!isOff(d, holidays)) continue;
    const last = runs[runs.length - 1];
    if (last && addDays(last.end, 1) === d) { last.end = d; last.holiday ||= holidays.has(d); }
    else runs.push({ start: d, end: d, holiday: holidays.has(d) });
  }
  const len = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;
  for (let i = 0; i + 1 < runs.length; i++) {
    const a = runs[i], b = runs[i + 1];
    const gap = len(a.end, b.start) - 2;
    const from = addDays(a.end, 1);
    if (from <= today || gap < 1 || gap > 4 || !(a.holiday || b.holiday)) continue;
    const total = len(a.start, b.end);
    if (total >= 10) return { from, to: addDays(b.start, -1), vacationDays: gap, totalDays: total, start: a.start, end: b.end };
  }
  return null;
}
