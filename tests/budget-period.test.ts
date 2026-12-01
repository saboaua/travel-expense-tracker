import { CALENDAR, addDays, isLastDayOfPeriod, nextPaydayWords, periodDates, periodFor, periodName, periodOf, previousPeriod, readPeriodRule, ruleSummary, type PeriodRule } from "../src/lib/personal/budget-period";
import { alertState, billsDueBy, monthsToFreeze, budgetView, type BudgetSetting, type ByArea } from "../src/lib/personal/budget";
import { monthLines, type FixedEntry } from "../src/lib/personal/fixed-costs";
import { pushMessage } from "../src/lib/push-text";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};

const next24: PeriodRule = { mode: "payday", day: 24, pays: "next" };
const same24: PeriodRule = { mode: "payday", day: 24, pays: "same" };
const last: PeriodRule = { mode: "payday", day: 0, pays: "same" };

// calendar month stays the default
eq(periodOf(CALENDAR, "2026-11-01"), { month: "2026-11-01", start: "2026-11-01", end: "2026-11-30", days: 30 }, "calendar: the 1st to the last day");
eq(periodFor(CALENDAR, "2026-02-14").end, "2026-02-28", "calendar: February ends on the 28th");
eq(readPeriodRule(null), CALENDAR, "no saved row means the calendar month");
eq(readPeriodRule({ mode: "payday", start_day: 24, pays_for: "next" }), next24, "a saved payday row is read");
eq(readPeriodRule({ mode: "payday", start_day: 99, pays_for: "x" }), { mode: "payday", day: 28, pays: "next" }, "a payday above 28 is held to 28; unknown pays_for means next month");

// the example from the feedback: salary on 24 Nov pays for December
eq(periodOf(next24, "2026-12-01"), { month: "2026-12-01", start: "2026-11-24", end: "2026-12-23", days: 30 }, "payday 24, next month: 24 Nov to 23 Dec is December");
eq(periodFor(next24, "2026-11-30").month, "2026-12-01", "30 Nov belongs to December");
eq(periodFor(next24, "2026-11-23").month, "2026-11-01", "23 Nov still belongs to November");
eq(periodFor(next24, "2026-12-23").month, "2026-12-01", "23 Dec is the last day of December");
eq(periodFor(next24, "2026-12-24").month, "2027-01-01", "24 Dec starts January");
eq(periodFor(next24, "2026-01-05").month, "2026-01-01", "early January belongs to January (period from 24 Dec)");
eq(periodOf(same24, "2026-11-01"), { month: "2026-11-01", start: "2026-11-24", end: "2026-12-23", days: 30 }, "payday 24, same month: 24 Nov to 23 Dec is November");
eq(periodFor(same24, "2026-12-10").month, "2026-11-01", "10 Dec belongs to November when pay is for the same month");

// last day of the month, and the year change
eq(periodOf(last, "2026-02-01"), { month: "2026-02-01", start: "2026-02-28", end: "2026-03-30", days: 31 }, "last day: starts on the last day of February");
eq(periodFor(last, "2026-03-31").month, "2026-03-01", "31 Mar starts the March period");
eq(periodOf(next24, "2027-01-01").start, "2026-12-24", "a January period starts the December before");
eq(periodOf({ mode: "payday", day: 28, pays: "same" }, "2026-02-01").end, "2026-03-27", "day 28 in February");

// every date is in exactly one period and periods touch with no gap
{
  let ok = true;
  for (const rule of [CALENDAR, next24, same24, last]) {
    for (let d = "2026-01-01"; d <= "2027-03-01"; d = addDays(d, 1)) {
      const p = periodFor(rule, d);
      if (!(d >= p.start && d <= p.end)) ok = false;
      const n = periodOf(rule, `${p.month.slice(0, 4)}-${String(Number(p.month.slice(5, 7)) % 12 + 1).padStart(2, "0")}-01`);
      if (Number(p.month.slice(5, 7)) < 12 && addDays(p.end, 1) !== n.start) ok = false;
    }
  }
  eq(ok, true, "every date sits in one period, and the next period starts the day after it ends");
}

// names, dates and words
const dec = periodOf(next24, "2026-12-01");
eq([periodName(dec), periodDates(dec)], ["December", "24 Nov to 23 Dec"], "the card names the period and shows its dates");
eq([previousPeriod(next24, dec).month, previousPeriod(next24, dec).end], ["2026-11-01", "2026-11-23"], "the previous period ends the day before");
eq([nextPaydayWords(dec, "2026-12-06"), nextPaydayWords(dec, "2026-12-22"), nextPaydayWords(dec, "2026-12-23")], ["Next payday in 18 days", "Next payday in 2 days", "Next payday tomorrow"], "next payday in N days");
eq([isLastDayOfPeriod(dec, "2026-12-23"), isLastDayOfPeriod(dec, "2026-12-22")], [true, false], "the alert day is the last day of the period");
eq(ruleSummary(next24, "2026-11-30"), "Your December budget runs from 24 Nov to 23 Dec.", "the form says what it will do");
eq(ruleSummary(CALENDAR, "2026-11-30"), "Your budget runs from the 1st to the last day of each month.", "calendar summary");

// the budget view counts days of the period, and keeps unpaid bills aside
const setting: BudgetSetting = { month: null, amount: 3000, currency: "AWG", limits: {}, alert_at_80: true };
const by = (n: number): ByArea => ({ groceries: n, utilities: 0, quick: 0, fuel: 0, house: 0, savings: 0, shopping: 0 });
const v0 = budgetView(setting, by(1000), "2026-12-06", 0, {}, { period: dec });
eq([v0.daysLeft, v0.daysInMonth, v0.perDay, v0.billsDue], [18, 30, 111, 0], "period days left and per-day without bills");
const v1 = budgetView(setting, by(1000), "2026-12-06", 0, {}, { period: dec, billsDue: 500 });
eq([v1.perDay, v1.billsDue], [83, 500], "unpaid bills are taken out before the per-day figure");
eq(budgetView(setting, by(1000), "2026-12-06", 0, {}, { period: dec, billsDue: 2500 }).perDay, null, "bills that use up what is left leave no per-day figure");
eq(budgetView(setting, by(1000), "2027-01-10", 0, {}, { period: dec }).daysLeft, 0, "a finished period has no days left");
eq(budgetView(setting, by(500), "2026-11-20", 0, {}, { period: dec }).pace, 0, "before a period starts its pace is zero");
eq(budgetView(setting, by(1000), "2026-11-10").daysLeft, 21, "no period given: the calendar month, as before");
const inp = { groceries: [], utilities: [], spends: [], projects: [], utilitiesDue: [{ amount_usd: 100, due_date: "2026-12-10" }, { amount_usd: 100, due_date: "2027-02-01" }, { amount_usd: 50, due_date: null }] };
eq(billsDueBy(inp, "USD", "2026-12-23"), 150, "only unpaid bills due by the period end (or without a date) are kept aside");

// alerts: 80%, all used, over
eq([alertState(100, 1000), alertState(800, 1000), alertState(1000, 1000), alertState(1001, 1000), alertState(5, 0)], ["ok", "near", "full", "over", "ok"], "alert state: near at 80%, full at 100%, over past it");
eq([pushMessage("budget", { item: "full" }, "details").body, pushMessage("budget", { item: "newperiod" }, "details").body], ["You have used all of this month's budget.", "Your new budget period starts tomorrow."], "the new alerts carry no amounts");
eq(pushMessage("budget", { item: "newperiod" }, "private").body, "A reminder about your monthly budget.", "private wording stays generic");

// card and gambling entries count by the period, not the calendar month
const entries: FixedEntry[] = [
  { kind: "gambling", on_date: "2026-11-20", amount: 10, currency: "AWG" },
  { kind: "gambling", on_date: "2026-11-25", amount: 20, currency: "AWG" },
  { kind: "gambling", on_date: "2026-12-10", amount: 30, currency: "AWG" },
];
eq(monthLines([], entries, "2026-12-01", { start: "2026-11-24", end: "2026-12-23" }).map((l) => l.amount), [50], "gambling entries between 24 Nov and 23 Dec count in December");
eq(monthLines([], entries, "2026-12-01").map((l) => l.amount), [30], "without a range the calendar month is used");


// changing the every-month budget keeps the months already gone as they were
const everyMonth: BudgetSetting = { id: "a", month: null, amount: 2000, currency: "AWG", limits: {}, alert_at_80: false };
eq(monthsToFreeze("2026-10-05T10:00:00Z", "2026-12-01", [everyMonth]), ["2026-10-01", "2026-11-01"], "October and November keep the old budget when December is changed");
eq(monthsToFreeze("2026-10-05T10:00:00Z", "2026-12-01", [everyMonth, { ...everyMonth, id: "b", month: "2026-11-01", amount: 900 }]), ["2026-10-01"], "a month with its own budget is left alone");
eq(monthsToFreeze("2026-12-02T10:00:00Z", "2026-12-01", [everyMonth]), [], "a budget made this month has no earlier months");
eq(monthsToFreeze(null, "2026-12-01", [everyMonth]), ["2026-11-01"], "no creation date: just the month before");
eq(monthsToFreeze("2019-01-01T00:00:00Z", "2026-12-01", [everyMonth]).length, 24, "never more than 24 months");
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("budget-period: all checks passed");
