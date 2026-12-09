import { alertStage, balanceRow, barScale, businessToday, daysToTake, initials, rankByLeft, summaryLine, buildLog, employeeBalance, filterLog, logMonths, monthLabel, monthsOf, seesEveryone, spanNote, workingDays } from "../src/lib/leave/overview-all";
let fails = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.error("FAIL", m, JSON.stringify(a), JSON.stringify(b)); } };
const line = (kind: "allowance" | "carry" | "bonus" | "taken" | "closed", days: number) => ({ kind, days });

// who sees everyone
eq(["owner", "hr", "approver", "employee", "view", undefined].map((r) => seesEveryone(r as never)), [true, true, false, false, false, false], "only owner and HR");

// bar share and tone
const good = employeeBalance([line("allowance", 26), line("carry", 2.5), line("taken", -19)]);
eq([good.left, good.total, good.taken, Math.round(good.share), good.tone], [9.5, 28.5, 19, 33, "good"], "plenty left is green");
const low = employeeBalance([line("allowance", 24), line("taken", -20.5)]);
eq([low.left, low.tone], [3.5, "warn"], "under 15% left is amber");
eq(employeeBalance([line("allowance", 24), line("taken", -20)]).tone, "good", "exactly 16.7% left is still green");
const zero = employeeBalance([line("allowance", 26), line("taken", -26)]);
eq([zero.left, zero.share, zero.tone], [0, 0, "warn"], "nothing left is amber with an empty bar");
const over = employeeBalance([line("allowance", 26), line("taken", -30)]);
eq([over.left, over.share, over.tone], [-4, 100, "bad"], "over-used is a full red bar");
const closed = employeeBalance([line("allowance", 20), line("closed", -2), line("taken", -4)]);
eq([closed.left, closed.total, closed.taken], [14, 20, 4], "closed days count in the total, not in taken");
eq(employeeBalance([]), { left: 0, total: 0, taken: 0, share: 0, tone: "warn" }, "no lines: no divide by zero");

// the log
const req = (id: string, member_id: string, from_date: string, to_date: string, status: string, created_at: string, days = 1) => ({ id, member_id, from_date, from_part: "full" as const, to_date, to_part: "full" as const, mid_part: "full" as const, days, status, entered_by: null, created_at });
const sick = (id: string, member_id: string, from_date: string, to_date: string, status: string, created_at: string) => ({ id, member_id, from_date, from_part: "full" as const, to_date, to_part: "full" as const, days: 1, status, created_at });
const log = buildLog(
  [req("r1", "a", "2026-12-14", "2026-12-14", "approved", "2026-12-01"), req("r2", "b", "2026-11-30", "2026-12-02", "pending", "2026-12-03"), req("r3", "a", "2026-12-20", "2026-12-21", "declined", "2026-12-04"), req("r4", "a", "2026-10-05", "2026-10-05", "cancelled", "2026-10-01")],
  [sick("s1", "b", "2026-12-10", "2026-12-10", "confirmed", "2026-12-10"), sick("s2", "a", "2026-12-11", "2026-12-11", "reported", "2026-12-11"), sick("s3", "a", "2026-12-12", "2026-12-12", "dismissed", "2026-12-12")],
);
eq(log.map((r) => r.id), ["s2", "s1", "r2", "r1"], "approved and waiting only, newest first");
eq(log.map((r) => [r.kind, r.waiting]), [["sick", true], ["sick", false], ["vacation", true], ["vacation", false]], "kind and waiting");

const f = (member: string, month: string, type: "all" | "vacation" | "sick" | "waiting") => filterLog(log, { member, month, type }).map((r) => r.id);
eq(f("all", "all", "all"), ["s2", "s1", "r2", "r1"], "no filter");
eq(f("a", "all", "all"), ["s2", "r1"], "one employee");
eq(f("all", "2026-11", "all"), ["r2"], "a request spanning two months shows in both");
eq(f("all", "2026-12", "vacation"), ["r2", "r1"], "vacation only");
eq(f("all", "2026-12", "sick"), ["s2", "s1"], "sick only");
eq(f("all", "all", "waiting"), ["s2", "r2"], "waiting: sick reports and vacation requests");
eq(f("b", "2026-12", "sick"), ["s1"], "all three filters together");
eq(f("all", "2026-09", "all"), [], "nothing in a month without requests");

// months
eq(monthsOf("2026-11-30", "2027-01-02"), ["2026-11", "2026-12", "2027-01"], "months a request touches, across a year end");
eq(logMonths(log, "2026-12-08"), ["2026-12", "2026-11"], "months with time off, newest first");
eq(logMonths([], "2026-12-08"), ["2026-12"], "the current month is always there");
eq(monthLabel("2026-12"), "December 2026", "month label");

// the "over N working days" line
eq(workingDays("2026-12-24", "2026-12-31"), 6, "weekdays from Thursday 24 to Thursday 31");
eq(spanNote({ from_date: "2026-12-24", to_date: "2026-12-31", days: 5 }), "over 6 working days", "a holiday takes a day off a span");
eq(spanNote({ from_date: "2026-12-10", to_date: "2026-12-11", days: 2 }), "", "no note when every day counts");
eq(spanNote({ from_date: "2026-12-14", to_date: "2026-12-14", days: 0.5 }), "", "no note for one day");

// stages by the business's local date (only the current calendar year has them)
eq(["2026-01-01", "2026-09-30"].map((d) => alertStage(d, 2026)), ["quiet", "quiet"], "Jan to Sep: no alert yet");
eq(["2026-10-01", "2026-10-31", "2026-11-01", "2026-11-30", "2026-12-01", "2026-12-31"].map((d) => alertStage(d, 2026)), ["oct", "oct", "nov", "nov", "dec", "dec"], "Oct yellow, Nov orange, Dec red");
eq([alertStage("2026-12-08", 2025), alertStage("2026-12-08", 2027)], ["none", "none"], "a past or future year has no stages");
// org time zone edge: 23:30 UTC on Dec 31 is still Dec 31 in Aruba (UTC-4) but already Jan 1 in Tokyo
const edge = new Date("2026-12-31T23:30:00Z");
eq([businessToday("America/Aruba", "x", edge), businessToday("Asia/Tokyo", "x", edge)], ["2026-12-31", "2027-01-01"], "local date follows the org zone");
eq([alertStage(businessToday("America/Aruba", "x", edge), 2026), alertStage(businessToday("Asia/Tokyo", "x", edge), 2026)], ["dec", "none"], "Jan 1 in the zone: the old year's alerts are over");
eq([businessToday(null, "2026-05-05"), businessToday("Not/AZone", "2026-05-05")], ["2026-05-05", "2026-05-05"], "no or bad zone: the fallback date");

// days to take and the row
eq([daysToTake(22.5, 10), daysToTake(10, 10), daysToTake(9.5, 10), daysToTake(-4, 10)], [12.5, 0, 0, 0], "days left minus the limit, never below 0");
const row = (left: number, limit: number | null, stage: "none" | "quiet" | "oct" | "nov" | "dec" = "nov", scale = 25) => balanceRow(left, limit, stage, scale);
const r1 = row(22.5, 10);
eq([r1.level, r1.chip, r1.toTake, r1.over, r1.base, r1.past, r1.tick], ["nov", "Take 12.5d to reach 10d", 12.5, 12.5, 40, 50, 40], "half days over the limit in November");
eq([row(22.5, 10, "oct").level, row(22.5, 10, "dec").level], ["oct", "dec"], "stage colour per month");
const q = row(19, 10, "quiet");
eq([q.level, q.chip, q.toTake, q.over], ["quiet", "9d over 10d", 0, 9], "Jan to Sep: grey note, nothing to take yet");
eq([row(19, 10, "none").level, row(19, 10, "none").chip], ["quiet", "9d over 10d"], "another year: no alert either");
const at = row(10, 10, "dec");
eq([at.level, at.chip, at.toTake, at.past], ["within", "Within 10d", 0, 0], "exactly at the limit is green");
eq([row(9.5, 10, "dec").level, row(9.5, 10, "quiet").chip], ["within", "Within 10d"], "within the limit stays green all year");
const neg = row(-4, 10, "dec");
eq([neg.level, neg.chip, neg.base, neg.past, neg.toTake], ["neg", "Over by 4d", 100, 0, 0], "negative balance: full red bar");
const none = row(22.5, null, "dec");
eq([none.level, none.chip, none.tick, none.past, none.toTake], ["plain", "", null, 0, 0], "no limit: plain bar, no tick, no alert");
eq(row(-2, null).chip, "Over by 2d", "no limit but negative still says over");
eq([row(40, 10, "nov", 40).base + row(40, 10, "nov", 40).past], [100], "bar never passes the end of the scale");

// only approved time reduces days left; a waiting request writes no ledger line
const base = [line("allowance", 26), line("carry", 6.5)];
const before = employeeBalance(base).left;
eq([before, daysToTake(before, 10)], [32.5, 22.5], "nothing booked");
const approved = employeeBalance([...base, line("taken", -5)]).left;
eq([approved, daysToTake(approved, 10)], [27.5, 17.5], "approved time is already out of days left");
eq(employeeBalance(base).left, before, "a waiting request has no ledger line, so it changes nothing");

// scale and ranking
eq([barScale([3, 22.5]), barScale([30.2, 5]), barScale([]), barScale([-4])], [25, 31, 25, 25], "scale: 25 or the highest balance rounded up");
eq(rankByLeft([{ left: 5, name: "B" }, { left: 22.5, name: "C" }, { left: 5, name: "A" }, { left: -4, name: "D" }]).map((x) => x.name), ["C", "A", "B", "D"], "highest first, then by name, negative last");

// summary line
const rows = [row(22.5, 10), row(19, 10), row(9, 10), row(-4, 10)];
eq(summaryLine(rows, 10, "nov"), { stage: "nov", text: "2 people must take 21.5d off in total to be back at 10d by Dec 31" }, "summary counts people and total days to take");
eq(summaryLine([row(19, 10, "quiet"), row(22.5, 10, "quiet"), row(5, 10, "quiet")], 10, "quiet"), { stage: "quiet", text: "2 people are over the 10d carry-over limit · alerts start in October" }, "quiet summary");
eq(summaryLine([row(12, 10, "dec")], 10, "dec")?.text, "1 person must take 2d off in total to be back at 10d by Dec 31", "one person");
eq(summaryLine([row(5, 10, "dec")], 10, "dec")?.text, "Everyone is within the 10d limit", "nobody to act");
eq([summaryLine(rows, null, "dec"), summaryLine(rows, 10, "none")], [null, null], "no limit or another year: no summary");
eq(summaryLine([row(12, 8, "dec")], 8, "dec")?.text, "1 person must take 4d off in total to be back at 8d by Dec 31", "the limit comes from the org, not 10");

eq([initials("Nestor Pieterez"), initials("Emiliana del Carmen Montero-Torres"), initials("cher"), initials("")], ["NP", "EM", "CH", "?"], "initials");

if (fails) process.exit(1);
console.log("leave-overview-all ok");
