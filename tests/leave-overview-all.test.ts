import { buildLog, employeeBalance, filterLog, logMonths, monthLabel, monthsOf, seesEveryone, spanNote, workingDays } from "../src/lib/leave/overview-all";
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

if (fails) process.exit(1);
console.log("leave-overview-all ok");
