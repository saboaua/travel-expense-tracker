import { arubaHolidays, easterSunday } from "../src/lib/holidays/rules";
import { holidaysFor, parseOnline } from "../src/lib/holidays/online";
import { parseHolidayFile, readHolidayDate } from "../src/lib/holidays/file";
import { bridgeTip, countdown, longWeekend, themeOf, upcoming } from "../src/lib/holidays/card";
import { isCountry } from "../src/lib/holidays/countries";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};
const dates = (y: number) => arubaHolidays(y).map((h) => h.date);

// Easter, known dates
eq([easterSunday(2026), easterSunday(2027), easterSunday(2028), easterSunday(2035)], ["2026-04-05", "2027-03-28", "2028-04-16", "2035-03-25"], "Easter Sunday");
// Aruba, checked against the published lists
eq(dates(2026), ["2026-01-01", "2026-01-25", "2026-02-16", "2026-03-18", "2026-04-03", "2026-04-06", "2026-04-27", "2026-05-01", "2026-05-14", "2026-12-25", "2026-12-26"], "Aruba 2026");
eq(dates(2027), ["2027-01-01", "2027-01-25", "2027-02-08", "2027-03-18", "2027-03-26", "2027-03-29", "2027-04-27", "2027-05-01", "2027-05-06", "2027-12-25", "2027-12-26"], "Aruba 2027");
eq(arubaHolidays(2027).find((h) => h.date === "2027-02-08")?.name, "Carnival Monday", "Carnival Monday is the Monday before Ash Wednesday");
eq(arubaHolidays(2035).some((h) => h.date === "2035-04-27") && arubaHolidays(2035).some((h) => h.date === "2035-03-18"), true, "2035: King's Day on a Friday, Flag Day stays on its Sunday");
eq(arubaHolidays(2032).find((h) => h.name === "King's Day")?.date, "2032-04-27", "2032: 27 April is a Tuesday");
eq(arubaHolidays(2021).find((h) => h.name === "King's Day")?.date, "2021-04-27", "2021: Tuesday");
eq(arubaHolidays(2026 + 0).length, 11, "eleven holidays");
// 27 April on a Sunday: 2025 is a Sunday
eq(arubaHolidays(2025).find((h) => h.name === "King's Day")?.date, "2025-04-26", "King's Day moves to Saturday when the 27th is a Sunday");

// the online list
const api = [
  { date: "2027-01-01", name: "New Year's Day", localName: "Nieuwjaarsdag", global: true, types: ["Public"] },
  { date: "2027-05-05", name: "Liberation Day", global: true, types: ["Optional"] },
  { date: "2027-06-01", name: "Regional day", global: false, types: ["Public"] },
  { date: "2027-12-25", name: "Christmas Day", global: true, types: ["Public"] },
  { date: "2027-12-25", name: "Christmas Day", global: true, types: ["Public"] },
  { date: "2026-12-25", name: "Wrong year", global: true, types: ["Public"] },
  { date: "nonsense", name: "Bad", global: true },
  { date: "2027-02-30", name: "Impossible", global: true, types: ["Public"] },
];
eq(parseOnline(api, 2027), [{ date: "2027-01-01", name: "New Year's Day" }, { date: "2027-12-25", name: "Christmas Day" }], "only whole-country public holidays of that year, each once");
eq(parseOnline("<html>", 2027), [], "not a list");
const fake = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const never = (async () => { throw new Error("no network"); }) as unknown as typeof fetch;
(async () => {
  const aw = await holidaysFor("AW", 2027, never);
  eq([aw.ok, aw.ok && aw.source, aw.ok && aw.days.length], [true, "builtin", 11], "Aruba needs no network");
  const nl = await holidaysFor("NL", 2027, fake(200, api));
  eq([nl.ok, nl.ok && nl.source, nl.ok && nl.days.length], [true, "api", 2], "another country comes from the service");
  eq(await holidaysFor("NL", 2027, fake(404, {})), { ok: false, reason: "unavailable" }, "a country the service does not know");
  eq(await holidaysFor("NL", 2027, fake(200, [])), { ok: false, reason: "unavailable" }, "an empty answer");
  eq(await holidaysFor("NL", 2027, fake(500, {})), { ok: false, reason: "offline" }, "the service is down");
  eq(await holidaysFor("NL", 2027, never), { ok: false, reason: "offline" }, "no network");
  eq([isCountry("AW"), isCountry("aw"), isCountry("ZZ"), isCountry(5)], [true, false, false, false], "country codes");

  finish();
})();

// files
eq(((r) => r && [r.date, r.rest.trim()])(readHolidayDate("25/1/2027 Betico Croes Day")), ["2027-01-25", "Betico Croes Day"], "a local date is day first");
eq(readHolidayDate("Dec 25, 2027")?.date, "2027-12-25", "month name first");
eq(readHolidayDate("4 Dec 2027")?.date, "2027-12-04", "day then month name");
eq(readHolidayDate("20271225")?.date, "2027-12-25", "compact");
eq(readHolidayDate("31/02/2027"), null, "not a real date");
const ics = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20270125", "SUMMARY:Betico Croes Day", "END:VEVENT", "BEGIN:VEVENT", "DTSTART:20270208T000000Z", "SUMMARY:Carnival\\, Monday", "DESCRIPTION:ignored", "END:VEVENT", "BEGIN:VEVENT", "SUMMARY:No date", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
eq(parseHolidayFile(ics), { days: [{ date: "2027-01-25", name: "Betico Croes Day" }, { date: "2027-02-08", name: "Carnival, Monday" }], skipped: 1 }, "a calendar file");
eq(parseHolidayFile("date,name\n2027-01-01, New Year's Day\n18/03/2027;National Anthem and Flag Day\n\nnot a holiday\n2027-01-01, New Year's Day"), { days: [{ date: "2027-01-01", name: "New Year's Day" }, { date: "2027-03-18", name: "National Anthem and Flag Day" }], skipped: 2 }, "a list, one per line, no duplicates");
eq(parseHolidayFile("2027-01-01"), { days: [], skipped: 1 }, "a date with no name is skipped");

// card
const set = new Set(arubaHolidays(2026).concat(arubaHolidays(2027)).map((h) => h.date));
eq(upcoming([{ date: "2026-12-26", name: "Boxing Day" }, { date: "2026-12-03", name: "Past" }, { date: "2026-12-25", name: "Christmas Day" }, { date: "2026-12-25", name: "Christmas Day" }], "2026-12-04").map((h) => h.date), ["2026-12-25", "2026-12-26"], "upcoming: from today, sorted, once");
eq(upcoming([{ date: "2026-12-04", name: "Today" }], "2026-12-04").length, 1, "a holiday today is still upcoming");
eq([longWeekend("2026-12-25", set), longWeekend("2027-01-25", set), longWeekend("2027-03-18", set), longWeekend("2027-05-01", set)], [3, 3, 0, 0], "long weekends: Friday, Monday, a Thursday, a Saturday");
const mid = new Set(["2027-12-25", "2027-12-26"]);
eq(longWeekend("2027-12-25", mid), 0, "Saturday and Sunday are no long weekend");
const tip = bridgeTip(set, "2026-12-04");
eq(tip, { from: "2026-12-28", to: "2026-12-31", vacationDays: 4, totalDays: 10, start: "2026-12-25", end: "2027-01-03" }, "Christmas to New Year: 4 days give 10 in a row");
eq(bridgeTip(new Set(), "2026-12-04"), null, "no holidays, no tip");
const t = new Date(2026, 11, 4, 19, 32, 0).getTime();
eq(countdown("2026-12-25", t), { days: 20, hours: 4, minutes: 28, seconds: 0, today: false }, "countdown to Christmas");
eq(countdown("2026-12-04", t).today, true, "the day itself");
eq(countdown("2026-12-01", t).today, true, "a day that is past stops at zero");
eq([themeOf("Christmas Day").icon, themeOf("Boxing Day").icon, themeOf("New Year's Day").effect, themeOf("Carnival Monday").effect, themeOf("King's Day").icon, themeOf("Good Friday").effect, themeOf("Betico Croes Day").icon, themeOf("Something else").key], ["tree", "gift", "confetti", "confetti", "crown", "none", "flag", "plain"], "each holiday gets its look");

function finish() { if (failed) { console.error(`${failed} failed`); process.exit(1); } }
