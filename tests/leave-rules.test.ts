import { rangeText } from "../src/lib/leave/format";
import { eachDay, fmtDays, halvesToDays, hasMiddle, isWeekend, partsOverlap, requestLines, totalHalves, validParts, type DayPart } from "../src/lib/leave/days";
import { ASSIGNABLE_ROLES, can, canEditBalanceOf, canManage, offersApproveNow, selfApproves } from "../src/lib/leave/permissions";
import { featuresFrom, placesFrom, inviteState, paidActive, placesLimit, placesUsed, resolveFeatures } from "../src/lib/leave/plan";
import { balanceOf, proRate } from "../src/lib/leave/allowance";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};

// weekends and ranges
eq([isWeekend("2026-12-26"), isWeekend("2026-12-27"), isWeekend("2026-12-28")], [true, true, false], "Sat and Sun are weekend");
eq(eachDay("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"], "a range across New Year");

// the worked example: 23-28 Dec 2026, 25 Dec is a holiday
const hol = new Set(["2026-12-25"]);
const none = new Map<string, DayPart>();
const total = (f: string, fp: DayPart, t: string, tp: DayPart, h = hol, c: Map<string, DayPart> = none, m: DayPart = "full") => halvesToDays(totalHalves(requestLines(f, fp, t, tp, h, c, m)));
eq(total("2026-12-23", "full", "2026-12-28", "full"), 3, "23-28 Dec takes 3 days: 23, 24 and 28");
eq(total("2026-12-22", "pm", "2026-12-28", "am"), 3, "22 Dec afternoon to 28 Dec morning also takes 3 (0.5 + 1 + 1 + 0.5)");
eq(requestLines("2026-12-23", "full", "2026-12-28", "full", hol, none).map((l) => l.why), ["counts", "counts", "holiday", "weekend", "weekend", "counts"], "why each day counts or not");
// closed days are never counted twice
eq(total("2026-12-23", "full", "2026-12-28", "full", hol, new Map<string, DayPart>([["2026-12-23", "full"], ["2026-12-24", "full"]])), 1, "two closed days already taken: only the 28th is left to take");
eq(total("2026-12-24", "full", "2026-12-24", "full", hol, new Map<string, DayPart>([["2026-12-24", "pm"]])), 0.5, "a full day on a half closed day takes the open half");
eq(total("2026-12-24", "pm", "2026-12-24", "pm", hol, new Map<string, DayPart>([["2026-12-24", "pm"]])), 0, "the closed half again takes nothing");
eq(total("2026-12-24", "am", "2026-12-24", "am", hol, new Map<string, DayPart>([["2026-12-24", "pm"]])), 0.5, "the open morning takes half");
// half days
eq(total("2026-12-21", "am", "2026-12-21", "am"), 0.5, "one morning");
eq(total("2026-12-21", "pm", "2026-12-21", "pm"), 0.5, "one afternoon");
eq(total("2026-12-21", "full", "2026-12-21", "full"), 1, "one day");
eq(total("2026-12-26", "full", "2026-12-27", "full"), 0, "a weekend takes nothing");
eq(total("2026-12-25", "am", "2026-12-25", "am"), 0, "half a holiday takes nothing");
// parts at the ends
eq([validParts("2026-12-21", "am", "2026-12-21", "am"), validParts("2026-12-21", "pm", "2026-12-23", "am"), validParts("2026-12-21", "am", "2026-12-23", "full"), validParts("2026-12-21", "full", "2026-12-23", "pm"), validParts("2026-12-23", "full", "2026-12-21", "full"), validParts("nope", "full", "2026-12-21", "full"), validParts("2026-12-21", "am", "2026-12-21", "pm"), validParts("2026-12-21", "x" as DayPart, "2026-12-23", "full")], [true, true, true, true, false, false, false, false], "each end of a longer request is free; one day keeps its rule; bad dates and parts are refused");
// flexible ends: 16 and 17 Dec 2026 (Wed, Thu)
for (const [fp, tp, want] of [["pm", "pm", 1], ["pm", "am", 1], ["am", "am", 1], ["am", "pm", 1], ["full", "pm", 1.5], ["am", "full", 1.5], ["full", "full", 2]] as const)
  eq(total("2026-12-16", fp, "2026-12-17", tp), want, `16 Dec ${fp} to 17 Dec ${tp} takes ${want}`);
eq(requestLines("2026-12-16", "pm", "2026-12-18", "pm", hol, none).map((l) => [l.part, l.halves]), [["pm", 1], ["full", 2], ["pm", 1]], "afternoon at both ends, whole day between");
eq(total("2026-12-23", "am", "2026-12-28", "pm"), 2, "morning of the 23rd to afternoon of the 28th, over a holiday and a weekend: 0.5 + 1 + 0.5");
eq(total("2026-12-24", "pm", "2026-12-28", "pm", hol, new Map<string, DayPart>([["2026-12-24", "pm"]])), 0.5, "a closed afternoon at the start takes nothing again");
// the days in between (midPart): 16 to 23 Dec 2026 is Wed to Wed, 19 and 20 are the weekend
eq(total("2026-12-16", "pm", "2026-12-23", "pm", hol, none, "pm"), 3, "16-23 Dec all afternoons: six working days at half a day each");
eq(requestLines("2026-12-16", "pm", "2026-12-18", "pm", hol, none, "pm").map((l) => [l.part, l.halves]), [["pm", 1], ["pm", 1], ["pm", 1]], "every afternoon: each day is the afternoon");
eq(requestLines("2026-12-16", "full", "2026-12-23", "full", hol, none, "am").filter((l) => l.why === "counts").map((l) => [l.date.slice(8), l.part, l.halves]), [["16", "full", 2], ["17", "am", 1], ["18", "am", 1], ["21", "am", 1], ["22", "am", 1], ["23", "full", 2]], "whole ends, mornings in between");
eq(total("2026-12-16", "full", "2026-12-23", "full", hol, none, "full"), 6, "the default middle is whole days as before");
eq(total("2026-12-16", "pm", "2026-12-17", "pm", hol, none, "am"), 1, "no days in between: the middle part changes nothing");
eq(total("2026-12-16", "full", "2026-12-18", "full", hol, new Map<string, DayPart>([["2026-12-17", "pm"]]), "pm"), 2, "a closed afternoon in between is not charged twice (1 + 0 + 1)");
eq(total("2026-12-23", "full", "2026-12-28", "full", hol, none, "pm"), 2.5, "23-28 Dec: whole 23rd, afternoon of the 24th, holiday and weekend nothing, whole 28th = 1 + 0.5 + 1");
eq([hasMiddle("2026-12-16", "2026-12-17"), hasMiddle("2026-12-16", "2026-12-18"), hasMiddle("2026-12-16", "2026-12-16"), hasMiddle("2026-12-16", "")], [false, true, false, false], "days in between exist from three calendar days");
eq([partsOverlap("am", "pm"), partsOverlap("am", "am"), partsOverlap("full", "pm"), partsOverlap("pm", "full")], [false, true, true, true], "overlap");
eq([fmtDays(14.5), fmtDays(14), fmtDays(0.5)], ["14.5", "14", "0.5"], "days as text");
eq(total("2026-12-30", "full", "2027-01-04", "full", new Set(["2027-01-01"])), 3, "a request across New Year: 30, 31 Dec and 4 Jan (1 Jan is a holiday)");

// the text of a range with a part for the days in between
eq(rangeText("2026-12-16", "pm", "2026-12-23", "pm", "pm"), "Wed 16 Dec (afternoon) to Wed 23 Dec (afternoon) (every afternoon)", "every afternoon");
eq(rangeText("2026-12-16", "am", "2026-12-23", "am", "am"), "Wed 16 Dec (morning) to Wed 23 Dec (morning) (every morning)", "every morning");
eq(rangeText("2026-12-16", "full", "2026-12-23", "full", "pm"), "Wed 16 Dec to Wed 23 Dec (afternoons in between)", "afternoons in between");
eq(rangeText("2026-12-16", "pm", "2026-12-17", "pm", "pm"), "Wed 16 Dec (afternoon) to Thu 17 Dec (afternoon)", "no days in between: no extra words");
eq(rangeText("2026-12-16", "full", "2026-12-23", "full"), "Wed 16 Dec to Wed 23 Dec", "whole days as before");

// who can do what
const owner = { role: "owner" as const }, hr = { role: "hr" as const }, ap = { role: "approver" as const }, emp = { role: "employee" as const }, view = { role: "view" as const };
const row = (a: Parameters<typeof can>[1]) => [owner, hr, ap, emp, view].map((p) => can(p, a));
eq(row("billing"), [true, false, false, false, false], "only the owner handles billing");
eq(row("manage_people"), [true, true, false, false, false], "owner and HR manage people");
eq(row("edit_allowance"), [true, true, false, false, false], "owner and HR edit days");
eq(row("manage_calendar"), [true, true, false, false, false], "owner and HR manage holidays and closed days");
eq(row("confirm_sick"), [true, true, true, false, false], "owner, HR and approvers confirm sick leave");
eq(row("see_sick_detail"), [true, true, true, false, false], "sick detail is for owner, HR and approvers");
eq(row("request"), [true, true, true, true, false], "View only cannot request");
eq(row("team_calendar"), [true, true, true, true, true], "everyone sees the calendar");
eq(row("approve"), [true, false, true, false, false], "approving: owner and approvers by role");
eq([can({ role: "hr", can_approve: true }, "approve"), can({ role: "employee", can_approve: true }, "approve"), can({ role: "view", can_approve: true }, "approve")], [true, true, false], "Can approve extra works on any role except View only");
eq([can(emp, "export"), can({ role: "employee", can_export: true }, "export"), can(hr, "export"), can({ role: "view", can_export: true }, "export")], [false, true, true, true], "Can export extra");
eq([canManage(hr, emp), canManage(hr, hr), canManage(hr, owner), canManage(owner, hr), canManage(owner, owner), canManage(emp, emp), canManage(ap, view)], [true, false, false, true, false, false, false], "who can change whom");
eq([canEditBalanceOf(hr, true), canEditBalanceOf(owner, true), canEditBalanceOf(hr, false), canEditBalanceOf(emp, false)], [false, true, true, false], "HR cannot change their own balance");
eq(ASSIGNABLE_ROLES.includes("owner" as never), false, "an owner cannot be assigned");
eq([selfApproves("approvers", emp), selfApproves("self", emp), selfApproves("mixed", emp), selfApproves("mixed", { role: "employee", approves_own: true })], [false, true, false, true], "approval modes");

// plans and places
const today = "2026-12-04";
const free = { plan: "free" as const, source: "free" as const };
const paid = { plan: "paid" as const, source: "paid" as const, seat_limit: 15, ends_on: "2027-06-30" };
eq([paidActive(free, today), paidActive(paid, today), paidActive({ ...paid, ends_on: "2026-12-03" }, today), paidActive({ ...paid, ends_on: null }, today), paidActive(null, today)], [false, true, false, true, false], "a paid plan runs until its end date");
eq(resolveFeatures(free, [], today), { export: false, ai_scans: false, self_approve: false, audit_full: false, schedule_tools: false, invoicing: false, jobs_unlimited: false, booking: false, routes: false, reports: false }, "a free business has no extras");
eq(resolveFeatures(paid, [], today), { export: true, ai_scans: true, self_approve: true, audit_full: true, schedule_tools: true, invoicing: true, jobs_unlimited: true, booking: true, routes: true, reports: true }, "a paid business has them all");
eq(resolveFeatures(free, [{ feature: "export", enabled: true }], today), { export: true, ai_scans: false, self_approve: false, audit_full: false, schedule_tools: false, invoicing: false, jobs_unlimited: false, booking: false, routes: false, reports: false }, "an admin can switch export on for a free business");
eq(resolveFeatures({ ...paid, ends_on: "2026-01-01" }, [], today).export, false, "an ended paid plan has none");
eq(resolveFeatures(paid, [{ feature: "ai_scans", enabled: false }], today).ai_scans, false, "an admin can switch one off");
eq([placesLimit(free, 4, today), placesLimit(paid, 4, today), placesLimit({ plan: "free", source: "admin", seat_limit: 25 }, 4, today), placesLimit({ plan: "free", source: "admin", seat_limit: 25, ends_on: "2026-01-01" }, 4, today), placesLimit({ plan: "paid", source: "paid" }, 4, today), placesLimit(null, 4, today)], [4, 15, 25, 4, 1000, 4], "the number of places");
const now = new Date("2026-12-04T12:00:00Z");
eq(placesUsed([
  { role: "owner", on_schedule: false, status: "joined" },
  { role: "hr", on_schedule: true, status: "joined" },
  { role: "employee", on_schedule: true, status: "joined" },
  { role: "view", on_schedule: true, status: "joined" },
  { role: "employee", on_schedule: true, status: "invited", invite_expires_at: "2026-12-10T00:00:00Z" },
  { role: "employee", on_schedule: true, status: "invited", invite_expires_at: "2026-12-01T00:00:00Z" },
  { role: "employee", on_schedule: false, status: "joined" },
  { role: "employee", on_schedule: true, status: "removed" },
], now), 3, "places: not the owner off the schedule, View only, expired invites, people off the schedule, or removed people");
eq([inviteState({ status: "invited", invite_expires_at: "2026-12-16T12:00:00Z" }, now), inviteState({ status: "invited", invite_expires_at: "2026-12-03T00:00:00Z" }, now), inviteState({ status: "joined" }, now)], [{ state: "invited", daysLeft: 12 }, { state: "expired", daysLeft: 0 }, { state: "joined", daysLeft: 0 }], "invite state");

// allowance
eq([proRate(20, "2026-01-01", 2026), proRate(20, "2025-06-01", 2026), proRate(20, "2027-01-01", 2026), proRate(20, "2026-07-01", 2026), proRate(24, "2026-12-01", 2026)], [20, 20, 0, 10, 2], "pro-rated allowance, to the half day");
eq(balanceOf([{ kind: "allowance", days: 20 }, { kind: "carry", days: 3 }, { kind: "bonus", days: 1 }, { kind: "taken", days: -8.5 }, { kind: "closed", days: -1 }]).left, 14.5, "balance 20 + 3 + 1 - 8.5 - 1 = 14.5");
eq(balanceOf([{ kind: "allowance", days: 20 }, { kind: "taken", days: -3 }], 2.5).available, 14.5, "available holds pending days back");
eq(balanceOf([{ kind: "allowance", days: 10 }, { kind: "giveback", days: 1 }, { kind: "adjust", days: -2 }]).left, 9, "give-backs and adjustments");

eq([offersApproveNow("approvers", { role: "owner" }), offersApproveNow("mixed", { role: "hr", approves_own: true }), offersApproveNow("mixed", { role: "hr" }), offersApproveNow("approvers", { role: "hr", approves_own: true })], [true, true, false, false], "who is offered Approve right away");
{
  const local = resolveFeatures(free, [], today);
  eq(featuresFrom({ export: true, invoicing: true, booking: true, jobs_unlimited: true, _places: 1000 }, local), { ...local, export: true, invoicing: true, booking: true, jobs_unlimited: true }, "the database's answer wins over the local working-out");
  eq([featuresFrom(null, local), featuresFrom("x", local), featuresFrom({ export: "yes" }, local)], [local, local, local], "without a usable answer the local one stays");
  eq([placesFrom({ _places: 25 }, 4), placesFrom({}, 4), placesFrom(null, 4), placesFrom({ _places: 0 }, 4)], [25, 4, 4, 4], "places from the database, else local");
}
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
