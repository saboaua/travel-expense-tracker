import type { HolidayDay } from "@/lib/holidays/rules";

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12, ene: 1, abr: 4, ago: 8, dic: 12, mrt: 3, mei: 5, okt: 10 };

function valid(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** A date in a list of holidays. Holiday lists are local: 4/12/2027 is 4 December. 2027-12-04, 4 Dec 2027 and Dec 4, 2027 are never mixed up. */
export function readHolidayDate(text: string): { date: string; rest: string } | null {
  let m = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text);
  if (m) { const d = valid(+m[1], +m[2], +m[3]); if (d) return { date: d, rest: text.replace(m[0], " ") }; }
  m = /\b(\d{8})\b/.exec(text);
  if (m) { const d = valid(+m[1].slice(0, 4), +m[1].slice(4, 6), +m[1].slice(6, 8)); if (d) return { date: d, rest: text.replace(m[0], " ") }; }
  m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(text);
  if (m) { const d = valid(+m[3], +m[2], +m[1]); if (d) return { date: d, rest: text.replace(m[0], " ") }; }
  const mon = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|ene|abr|ago|dic|mrt|mei|okt)[a-z]*";
  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s.-]*${mon}\\.?[\\s,.-]*(\\d{4})\\b`, "i").exec(text);
  if (m) { const d = valid(+m[3], MONTHS[m[2].toLowerCase()], +m[1]); if (d) return { date: d, rest: text.replace(m[0], " ") }; }
  m = new RegExp(`\\b${mon}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "i").exec(text);
  if (m) { const d = valid(+m[3], MONTHS[m[1].toLowerCase()], +m[2]); if (d) return { date: d, rest: text.replace(m[0], " ") }; }
  return null;
}

const clean = (s: string) => s.replace(/\\[nN]/g, " ").replace(/\\([,;\\])/g, "$1").replace(/["\s]+/g, " ").replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g, "").slice(0, 120);

export type ParsedHolidays = { days: HolidayDay[]; skipped: number };

/** An uploaded calendar (.ics) or a list with one holiday per line ("2027-01-25, Betico Croes Day"). Nothing else in the file is kept. */
export function parseHolidayFile(text: string): ParsedHolidays {
  const days: HolidayDay[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  const add = (date: string, name: string) => {
    const n = clean(name);
    if (!n) { skipped++; return; }
    const key = `${date}|${n}`;
    if (!seen.has(key) && days.length < 400) { seen.add(key); days.push({ date, name: n }); }
  };
  const body = text.slice(0, 500_000).replace(/\r\n?/g, "\n");
  if (/BEGIN:VCALENDAR/i.test(body)) {
    const unfolded = body.replace(/\n[ \t]/g, "");
    for (const ev of unfolded.split(/BEGIN:VEVENT/i).slice(1)) {
      const start = /^DTSTART[^:\n]*:(\d{8})/im.exec(ev);
      const name = /^SUMMARY[^:\n]*:(.*)$/im.exec(ev);
      const d = start ? valid(+start[1].slice(0, 4), +start[1].slice(4, 6), +start[1].slice(6, 8)) : null;
      if (d && name) add(d, name[1]); else skipped++;
    }
    return { days: days.sort((a, b) => a.date.localeCompare(b.date)), skipped };
  }
  for (const line of body.split("\n")) {
    if (!line.trim()) continue;
    const r = readHolidayDate(line);
    if (r) add(r.date, r.rest); else skipped++;
  }
  return { days: days.sort((a, b) => a.date.localeCompare(b.date)), skipped };
}
