/** Reads the date printed on a receipt. The AI copies what is printed; this decides what it means. */

/** Currencies of places that write month first (MM/DD/YYYY). Everywhere else is day first. */
export const MONTH_FIRST_CURRENCIES = new Set(["USD", "CAD", "PHP"]);
const DAY = 24 * 3600 * 1000;
/** A receipt scanned within three weeks of its date counts as recent. */
const RECENT_DAYS = 21;

export function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (y > 2400) y -= 543; // Buddhist calendar years (Thailand)
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** A purchase is never in the future (a day and a half of slack for time zones) and is not older than five years. */
export function plausibleDate(date: string, today: Date): boolean {
  const t = Date.parse(date);
  return !Number.isNaN(t) && t <= today.getTime() + 36 * 3600 * 1000 && t >= today.getTime() - 5 * 365 * DAY;
}

/** Whether a place writes month first, from the receipt's currency (unknown currency: month first, as before). */
export function monthFirstFor(currency?: string | null): boolean {
  return !currency || MONTH_FIRST_CURRENCIES.has(currency.toUpperCase());
}

/**
 * 04/12/2026 is 4 December or 12 April. Both are real dates, so the format of the country is only a guess: stores in one
 * town print both. Keep the country's reading, unless it is not a recent date and the other reading is. Returns the
 * readings that can be true, best first.
 */
export function ambiguousReadings(y: number, a: number, b: number, monthFirst: boolean, today: Date): string[] {
  const own = monthFirst ? iso(y, a, b) : iso(y, b, a);
  const other = monthFirst ? iso(y, b, a) : iso(y, a, b);
  const real = [own, other].filter((v): v is string => !!v && plausibleDate(v, today));
  if (real.length < 2 || a === b) return real.slice(0, 1);
  const age = (v: string) => (today.getTime() - Date.parse(v)) / DAY;
  const recent = (v: string) => age(v) <= RECENT_DAYS;
  return !recent(own!) && recent(other!) ? [other!, own!] : [own!, other!];
}

/** Dates that can be read from one line: numeric with 2 or 4 digit years, year first, and with a month name. */
export function readPrintedDate(printed: string, monthFirst: boolean, today: Date): string[] {
  const out: string[] = [];
  const push = (v: string | null) => v && out.push(v);
  // 2026-12-04, 2026/12/04
  for (const m of printed.matchAll(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) push(iso(+m[1], +m[2], +m[3]));
  // 12/4/2026, 04.12.26, 4-12-2026. A dot is a European date: day first.
  for (const m of printed.matchAll(/\b(\d{1,2})([/.\-])(\d{1,2})\2(\d{4}|\d{2})\b/g)) {
    const a = +m[1], b = +m[3], y = +m[4];
    if (a > 12) push(iso(y, b, a));
    else if (b > 12) push(iso(y, a, b));
    else for (const v of ambiguousReadings(y < 100 ? y + 2000 : y > 2400 ? y - 543 : y, a, b, m[2] === "." ? false : monthFirst, today)) push(v);
  }
  return out;
}

/**
 * The date of a receipt. printed is the date exactly as the AI copied it, aiDate is the AI's own YYYY-MM-DD. A
 * printed date that can be read by the rules above wins over the AI's reading, because the AI cannot tell 4 December
 * from 12 April and the rules can. Without a readable printed date the AI's date is used if it can be true.
 */
export function resolveReceiptDate(printed: unknown, aiDate: unknown, currency: string | null | undefined, today: string): string | null {
  const now = new Date(`${today}T12:00:00Z`);
  if (typeof printed === "string" && printed.trim()) {
    for (const c of readPrintedDate(printed.trim().slice(0, 40), monthFirstFor(currency), now)) if (plausibleDate(c, now)) return c;
  }
  if (typeof aiDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(aiDate) && plausibleDate(aiDate, now)) return aiDate;
  return null;
}
