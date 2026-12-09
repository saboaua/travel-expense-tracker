import { cellInfo, cellLabel, daysInMonth, fieldDay, longDay, monthGrid, openHalves, partHalves, phaseOf, pickDay, shiftMonth, weekdayHeads, type Sel } from "../src/lib/leave/range-calendar";
import { requestLines } from "../src/lib/leave/days";
let fails = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.error("FAIL", m, JSON.stringify(a), JSON.stringify(b)); } };

// month grid: December 2026 starts on a Tuesday
const dec = monthGrid({ year: 2026, month: 11 });
eq(dec.length % 7, 0, "whole weeks");
eq(dec.findIndex((d) => d === "2026-12-01"), 1, "Monday first: Tuesday the 1st is the second cell");
eq(monthGrid({ year: 2026, month: 11 }, 0).findIndex((d) => d === "2026-12-01"), 2, "Sunday first: third cell");
eq(dec.filter(Boolean).length, 31, "31 days");
eq(dec.filter(Boolean)[30], "2026-12-31", "last day");
eq(weekdayHeads().map((h) => h.short).join(""), "MTWTFSS", "Monday first heads");
eq(weekdayHeads(0).map((h) => h.short).join(""), "SMTWTFS", "Sunday first heads");
eq(weekdayHeads()[0].long, "Monday", "long name");
// month starting on a Monday has no leading blank when Monday first (June 2026 starts Monday)
eq(monthGrid({ year: 2026, month: 5 })[0], "2026-06-01", "no blank when the 1st is the week start");
eq(monthGrid({ year: 2026, month: 5 }, 0)[0], null, "one blank for Sunday first");

// leap February
eq(daysInMonth(2024, 1), 29, "2024 leap");
eq(daysInMonth(2026, 1), 28, "2026 not leap");
eq(daysInMonth(2100, 1), 28, "2100 not leap");
eq(daysInMonth(2000, 1), 29, "2000 leap");
eq(monthGrid({ year: 2024, month: 1 }).filter(Boolean).pop(), "2024-02-29", "leap grid ends on the 29th");

// month boundaries
eq(shiftMonth({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 }, "Dec to Jan");
eq(shiftMonth({ year: 2026, month: 0 }, -1), { year: 2025, month: 11 }, "Jan back to Dec");
eq(shiftMonth({ year: 2026, month: 5 }, 14), { year: 2027, month: 7 }, "many months");
eq(shiftMonth({ year: 2026, month: 5 }, -18), { year: 2024, month: 11 }, "many months back");

// labels
eq(longDay("2026-12-15"), "Tuesday 15 December 2026", "long day");
eq(fieldDay("2026-12-15"), "Tue, 15 Dec", "field day");

// state machine
const E: Sel = { from: "", to: "" };
eq(phaseOf(E), "empty", "empty phase");
const a = pickDay(E, "2026-12-15");
eq(a, { from: "2026-12-15", to: "" }, "first tap");
eq(phaseOf(a), "awaiting", "awaiting");
const b = pickDay(a, "2026-12-23");
eq(b, { from: "2026-12-15", to: "2026-12-23" }, "second tap fills the range");
eq(phaseOf(b), "done", "done");
eq(pickDay(a, "2026-12-15"), { from: "2026-12-15", to: "2026-12-15" }, "same day twice is a single day");
eq(phaseOf(pickDay(a, "2026-12-15")), "done", "single day is finished");
eq(pickDay(a, "2026-12-10"), { from: "2026-12-10", to: "" }, "earlier day restarts");
eq(pickDay(b, "2026-12-28"), { from: "2026-12-28", to: "" }, "tap after a finished range starts a new one");
eq(pickDay(b, "2026-12-16"), { from: "2026-12-16", to: "" }, "tap inside a finished range starts a new one");
eq(pickDay({ from: "2026-12-15", to: "2026-12-15" }, "2026-12-15"), { from: "2026-12-15", to: "" }, "tap after a single day starts new");
eq(pickDay(pickDay(E, "2026-12-30"), "2027-01-03"), { from: "2026-12-30", to: "2027-01-03" }, "across a month boundary");
eq(pickDay(pickDay(E, "2024-02-28"), "2024-03-01"), { from: "2024-02-28", to: "2024-03-01" }, "across leap February");
// bounds
eq(pickDay(E, "2026-12-01", { min: "2026-12-08" }), E, "past day ignored");
eq(pickDay(a, "2026-12-20", { max: "2026-12-18" }), a, "after max ignored");
eq(pickDay(E, "2026-12-08", { min: "2026-12-08" }), { from: "2026-12-08", to: "" }, "min itself is allowed");
eq(pickDay(E, "2026-12-01"), { from: "2026-12-01", to: "" }, "no bounds for HR");

// parts to halves
eq(partHalves("full"), { top: true, bottom: true }, "full fills both");
eq(partHalves("am"), { top: true, bottom: false }, "morning is the top");
eq(partHalves("pm"), { top: false, bottom: true }, "afternoon is the bottom");
eq(openHalves("full", "pm"), { top: true, bottom: false }, "closed afternoon leaves the morning");
eq(openHalves("pm", "pm"), { top: false, bottom: false }, "afternoon on a closed afternoon is nothing");
eq(openHalves("full", "full"), { top: false, bottom: false }, "closed day");
eq(openHalves("am", undefined), { top: true, bottom: false }, "no closure");

// cells, using requestLines for the counting
const hol = new Set(["2026-12-25"]);
const closed = new Map<string, "full" | "am" | "pm">([["2026-12-24", "pm"], ["2026-12-31", "full"]]);
const sel: Sel = { from: "2026-12-23", to: "2026-12-28" };
const lines = requestLines(sel.from, "pm", sel.to, "am", hol, closed, "full");
const L = new Map(lines.map((l) => [l.date, l] as const));
const cell = (d: string, s: Sel = sel) => cellInfo(d, { sel: s, today: "2026-12-08", bounds: { min: "2026-12-08" }, holidays: hol, closed, line: L.get(d) });
const c23 = cell("2026-12-23");
eq([c23.selected, c23.start, c23.end, c23.counts, c23.top, c23.bottom], [true, true, false, true, false, true], "start afternoon: bottom half");
const c24 = cell("2026-12-24");
eq([c24.counts, c24.top, c24.bottom, c24.closed], [true, true, false, "pm"], "closed afternoon: only the morning is painted");
eq([cell("2026-12-25").counts, cell("2026-12-25").holiday], [false, true], "holiday takes nothing");
eq(cell("2026-12-26").counts, false, "weekend takes nothing");
const c28 = cell("2026-12-28");
eq([c28.end, c28.top, c28.bottom], [true, true, false], "end morning: top half");
eq(cell("2026-12-29").selected, false, "after the range");
eq(cell("2026-12-07").disabled, true, "past is disabled");
eq(cell("2026-12-08").today, true, "today flagged");
eq(cell("2026-12-08").disabled, false, "today itself can be picked");
eq(cell("2026-12-31").closed, "full", "closed day flagged");
const single = cellInfo("2026-12-15", { sel: { from: "2026-12-15", to: "" }, today: "2026-12-08", holidays: hol, closed, line: requestLines("2026-12-15", "full", "2026-12-15", "full", hol, closed)[0] });
eq([single.start, single.end, single.counts], [true, true, true], "awaiting first day shows as a single day");
eq(cellLabel(single), "Tuesday 15 December 2026, selected, single day", "single label");
eq(cellLabel(c23), "Wednesday 23 December 2026, selected, start", "start label");
eq(cellLabel(c28), "Monday 28 December 2026, selected, end", "end label");
eq(cellLabel(cell("2026-12-25")), "Friday 25 December 2026, selected, public holiday, takes nothing off", "holiday label");
eq(cellLabel(cell("2026-12-07")), "Monday 7 December 2026, not available", "disabled label");

if (fails) process.exit(1);
console.log("leave-range-calendar ok");
