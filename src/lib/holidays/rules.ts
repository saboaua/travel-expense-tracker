/** National holidays that follow fixed rules, worked out in code so no list has to be kept up to date. */

export type HolidayDay = { date: string; name: string };

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Easter Sunday of a year (the Gregorian calendar, Meeus/Jones/Butcher). */
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(year, month, day);
}

export function addDays(date: string, n: number): string {
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday. */
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Aruba's public holidays. King's Day moves to the 26th when the 27th is a Sunday; the others stay on their date, also at a weekend. */
export function arubaHolidays(year: number): HolidayDay[] {
  const easter = easterSunday(year);
  const kings = weekday(ymd(year, 4, 27)) === 0 ? ymd(year, 4, 26) : ymd(year, 4, 27);
  return [
    { date: ymd(year, 1, 1), name: "New Year's Day" },
    { date: ymd(year, 1, 25), name: "Betico Croes Day" },
    { date: addDays(easter, -48), name: "Carnival Monday" },
    { date: ymd(year, 3, 18), name: "National Anthem and Flag Day" },
    { date: addDays(easter, -2), name: "Good Friday" },
    { date: addDays(easter, 1), name: "Easter Monday" },
    { date: kings, name: "King's Day" },
    { date: ymd(year, 5, 1), name: "Labour Day" },
    { date: addDays(easter, 39), name: "Ascension Day" },
    { date: ymd(year, 12, 25), name: "Christmas Day" },
    { date: ymd(year, 12, 26), name: "Boxing Day" },
  ].sort((a, b) => a.date.localeCompare(b.date));
}

/** Countries whose list is worked out here. */
export const BUILT_IN: Record<string, (year: number) => HolidayDay[]> = { AW: arubaHolidays };
