/** Pure helpers for the range calendar of the time off forms: the month grid, the pick-two-days state machine and what each day cell shows. */
import { isWeekend, type DayLine, type DayPart } from "./days";

/** A chosen range. `to` is "" until a last day is picked: with only `from` set the request is a single day (and the next tap may extend it). */
export type Sel = { from: string; to: string };
/** A month on screen. `month` is 0 for January. */
export type YM = { year: number; month: number };
/** 0 = Sunday, 1 = Monday. The team calendar of this app starts on Monday, so the picker does too. */
export type WeekStart = 0 | 1;
export const WEEK_START: WeekStart = 1;

const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const isoOf = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;
export const ymOf = (iso: string): YM => ({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) - 1 });
export const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** The month `delta` months away (carries over the year in both directions). */
export function shiftMonth(ym: YM, delta: number): YM {
  const n = ym.year * 12 + ym.month + delta;
  return { year: Math.floor(n / 12), month: ((n % 12) + 12) % 12 };
}
export const monthTitle = (ym: YM) => `${MONTHS[ym.month]} ${ym.year}`;

/** The cells of a month, row by row (7 per row): null for the blanks before the 1st and after the last day, an ISO date for every day. */
export function monthGrid(ym: YM, weekStart: WeekStart = WEEK_START): (string | null)[] {
  const lead = (dow(isoOf(ym.year, ym.month, 1)) - weekStart + 7) % 7;
  const n = daysInMonth(ym.year, ym.month);
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: n }, (_, i) => isoOf(ym.year, ym.month, i + 1))];
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** The seven column heads in order: a letter for the grid and the full name for screen readers. */
export function weekdayHeads(weekStart: WeekStart = WEEK_START): { short: string; long: string }[] {
  return Array.from({ length: 7 }, (_, i) => { const name = DAYS[(weekStart + i) % 7]; return { short: name[0], long: name }; });
}

/** "Tuesday 15 December 2026" */
export const longDay = (iso: string) => `${DAYS[dow(iso)]} ${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** "Tue, 15 Dec" */
export const fieldDay = (iso: string) => `${DAYS[dow(iso)].slice(0, 3)}, ${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)}`;

export type Bounds = { min?: string; max?: string };
/** Is this day outside what may be picked (before `min`, after `max`)? */
export const outOfBounds = (day: string, b: Bounds = {}) => (!!b.min && day < b.min) || (!!b.max && day > b.max);

/** Where the picking is: nothing yet, a first day waiting for a last day, or a finished range (a single day counts as finished once the same day is tapped twice). */
export const phaseOf = (sel: Sel): "empty" | "awaiting" | "done" => (!sel.from ? "empty" : sel.to ? "done" : "awaiting");

/**
 * Tap a day. First tap: the first day. Second tap: the last day; the same day again makes it a single day; an earlier day restarts the range.
 * A tap after a finished range starts a new range. Days outside the bounds do nothing.
 */
export function pickDay(sel: Sel, day: string, bounds: Bounds = {}): Sel {
  if (outOfBounds(day, bounds)) return sel;
  if (!sel.from || sel.to) return { from: day, to: "" };
  if (day < sel.from) return { from: day, to: "" };
  return { from: sel.from, to: day };
}

/** Which halves of a day cell a part fills: the morning is the top, the afternoon the bottom. */
export const partHalves = (part: DayPart): { top: boolean; bottom: boolean } => ({ top: part !== "pm", bottom: part !== "am" });
/** The halves of a day that are asked for and still open (a company closed half is not asked for again). */
export function openHalves(part: DayPart, closed: DayPart | undefined): { top: boolean; bottom: boolean } {
  const ask = partHalves(part);
  const shut = closed ? partHalves(closed) : { top: false, bottom: false };
  return { top: ask.top && !shut.top, bottom: ask.bottom && !shut.bottom };
}

export type Cell = {
  date: string; day: number; disabled: boolean; weekend: boolean; today: boolean; holiday: boolean; closed?: DayPart;
  selected: boolean; start: boolean; end: boolean;
  /** inside the range and it takes something off */
  counts: boolean;
  /** halves painted for a counted selected day */
  top: boolean; bottom: boolean;
};

/** Everything a day cell needs to look right. `line` is that day's entry from requestLines (the counting stays there). */
export function cellInfo(date: string, c: { sel: Sel; today: string; bounds?: Bounds; holidays: ReadonlySet<string>; closed: ReadonlyMap<string, DayPart>; line?: DayLine }): Cell {
  const last = c.sel.to || c.sel.from;
  const selected = !!c.sel.from && date >= c.sel.from && date <= last;
  const weekend = isWeekend(date);
  const holiday = c.holidays.has(date);
  const closed = c.closed.get(date);
  const counts = selected && (c.line ? c.line.halves > 0 : !weekend && !holiday && closed !== "full");
  const halves = counts ? openHalves(c.line?.part ?? "full", closed) : { top: false, bottom: false };
  return {
    date, day: Number(date.slice(8, 10)), disabled: outOfBounds(date, c.bounds), weekend, today: date === c.today, holiday, closed,
    selected, start: selected && date === c.sel.from, end: selected && date === last, counts, top: halves.top, bottom: halves.bottom,
  };
}

/** The spoken label: "Tuesday 15 December 2026, selected, start". */
export function cellLabel(c: Cell): string {
  const bits = [longDay(c.date)];
  if (c.selected) bits.push("selected" + (c.start && c.end ? ", single day" : c.start ? ", start" : c.end ? ", end" : ""));
  if (c.today) bits.push("today");
  if (c.holiday) bits.push("public holiday");
  if (c.closed) bits.push(c.closed === "full" ? "company closed" : c.closed === "am" ? "company closed in the morning" : "company closed in the afternoon");
  if (c.selected && !c.counts) bits.push("takes nothing off");
  if (c.disabled) bits.push("not available");
  return bits.join(", ");
}
