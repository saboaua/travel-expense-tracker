import { myUpcoming, scheduleMix, myGlance, canEditSchedule, clashWith, dayShifts, offMap, overlaps, shiftHours, shiftRow, validateShift, weekDays, weekHours, weekStart, type Shift, type ShiftInput } from "../src/lib/schedule/shifts";
let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

eq("a Wednesday's week starts on Monday", weekStart("2026-12-16"), "2026-12-14");
eq("a Sunday belongs to the week before", weekStart("2026-12-20"), "2026-12-14");
eq("a Monday starts its own week", weekStart("2026-12-14"), "2026-12-14");
eq("across the year end", weekDays("2026-12-28"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);

eq("8 to 16:30 is 8.5 hours", shiftHours("08:00", "16:30"), 8.5);
eq("an overnight shift runs past midnight", shiftHours("22:00", "06:00"), 8);

const base: ShiftInput = { member_id: "m1", shift_date: "2026-12-14", start_time: "08:00", end_time: "16:00", kind: "office", place: "", address: "", notes: "" };
eq("a good shift passes", validateShift(base), null);
eq("someone is needed", validateShift({ ...base, member_id: "" }), "Choose who works this shift.");
eq("same start and end", validateShift({ ...base, end_time: "08:00" }), "The start and the end can't be the same time.");
eq("too long", validateShift({ ...base, start_time: "04:00", end_time: "21:00" }), "A shift can be up to 16 hours.");
eq("a job site needs a name", validateShift({ ...base, kind: "site" }), "Enter the site or project name.");
eq("a job site with a name passes", validateShift({ ...base, kind: "site", place: "Harbour Tower" }), null);
eq("bad date", validateShift({ ...base, shift_date: "14-12-2026" }), "Pick the date.");

eq("row is tidied, empty text becomes null", shiftRow({ ...base, place: "  Harbour   Tower ", notes: " " }).place, "Harbour Tower");
eq("notes empty is null", shiftRow({ ...base, notes: " " }).notes, null);
eq("only a job site keeps an address", shiftRow({ ...base, kind: "office", address: "Main St" }).address, null);
eq("a job site keeps its address", shiftRow({ ...base, kind: "site", place: "X", address: "Main St" }).address, "Main St");

eq("overlap", overlaps({ start_time: "08:00", end_time: "12:00" }, { start_time: "11:00", end_time: "15:00" }), true);
eq("back to back is not an overlap", overlaps({ start_time: "08:00", end_time: "12:00" }, { start_time: "12:00", end_time: "15:00" }), false);
eq("an overnight shift covers the evening", overlaps({ start_time: "22:00", end_time: "06:00" }, { start_time: "23:00", end_time: "23:30" }), true);

const s = (id: string, member: string, date: string, a: string, b: string): Shift => ({ id, org_id: "o", member_id: member, shift_date: date, start_time: a, end_time: b, kind: "office", place: null, address: null, notes: null, published: false });
const list = [s("1", "m1", "2026-12-14", "08:00", "12:00"), s("2", "m2", "2026-12-14", "08:00", "12:00"), s("3", "m1", "2026-12-15", "09:00", "17:00")];
eq("a clash is the same person, day and time", clashWith(list, { member_id: "m1", shift_date: "2026-12-14", start_time: "11:00", end_time: "14:00" })?.id, "1");
eq("another person is no clash", clashWith(list, { member_id: "m3", shift_date: "2026-12-14", start_time: "11:00", end_time: "14:00" }), null);
eq("editing a shift does not clash with itself", clashWith(list, { member_id: "m1", shift_date: "2026-12-14", start_time: "09:00", end_time: "11:00" }, "1"), null);
eq("a day's shifts, earliest first", dayShifts([s("a", "m1", "2026-12-14", "13:00", "17:00"), s("b", "m2", "2026-12-14", "07:00", "11:00")], "2026-12-14").map((x) => x.id), ["b", "a"]);
eq("hours per person", [...weekHours(list)], [["m1", 12], ["m2", 4]]);

const off = offMap([
  { member_id: "m1", from_date: "2026-12-28", to_date: "2026-12-30", kind: "vacation", status: "approved" },
  { member_id: "m1", from_date: "2027-01-04", to_date: "2027-01-05", kind: "vacation", status: "pending" },
  { member_id: "m1", from_date: "2026-12-21", to_date: "2026-12-21", kind: "sick" },
  { member_id: "m2", from_date: "2026-12-14", to_date: "2026-12-14", kind: "away" },
]);
eq("approved vacation and sick days are days off", [...(off.get("m1") ?? [])].map(([d, k]) => `${d} ${k}`).sort(), ["2026-12-21 sick", "2026-12-28 vacation", "2026-12-29 vacation", "2026-12-30 vacation"]);
eq("a waiting request is not a day off yet", off.get("m1")?.has("2027-01-04"), false);
eq("someone else's day off", off.get("m2")?.get("2026-12-14"), "away");
eq("managers edit, others read", ["owner", "hr", "approver", "employee", "view"].map(canEditSchedule), [true, true, true, false, false]);

const g = myGlance([s("1", "m1", "2026-12-14", "08:00", "12:00"), s("2", "m2", "2026-12-14", "08:00", "12:00"), s("3", "m1", "2026-12-15", "09:00", "17:00"), s("4", "m1", "2026-12-16", "09:00", "17:00"), s("5", "m1", "2026-12-17", "09:00", "17:00"), s("6", "m1", "2026-12-18", "09:00", "17:00"), s("7", "m3", "2026-12-13", "09:00", "17:00")], "m1", "2026-12-14", "09:30");
eq("my shifts today", g.today.map((x) => x.id), ["1"]);
eq("my next shifts, three at most, in order", g.next.map((x) => x.id), ["3", "4", "5"]);
eq("people working today", g.working, 2);
eq("not done while a shift is running", g.allDone, false);
eq("done once today's shifts have ended", myGlance([s("1", "m1", "2026-12-14", "08:00", "12:00")], "m1", "2026-12-14", "12:30").allDone, true);
eq("nothing today and nothing booked", myGlance([], "m1", "2026-12-14", "09:00"), { today: [], next: [], working: 0, allDone: false });

eq("no shifts reads as not planned", scheduleMix([]).title, "Not planned");
eq("office and remote is hybrid", scheduleMix([{ kind: "remote" }, { kind: "office" }, { kind: "office" }]), { title: "Hybrid", text: "Office · Remote" });
eq("one place names it", scheduleMix([{ kind: "site" }]).title, "Job site");
eq("with a job site it is mixed", scheduleMix([{ kind: "office" }, { kind: "site" }]).title, "Mixed");

{
  const mk = (id: string, d: string, a: string, b: string, kind: Shift["kind"] = "office"): Shift => ({ id, org_id: "o", member_id: "m1", shift_date: d, start_time: a, end_time: b, kind, place: null, address: null, notes: null, published: true });
  const sh = [mk("a", "2026-12-11", "08:30", "12:30"), mk("b", "2026-12-14", "08:30", "17:00"), mk("c", "2026-12-15", "09:00", "17:00", "remote")];
  const early = myUpcoming(sh, "m1", "2026-12-11", "09:00");
  eq("a shift still running today is next", early.next?.id, "a");
  const late = myUpcoming(sh, "m1", "2026-12-11", "13:00");
  eq("a shift that ended is skipped", late.next?.id, "b");
  eq("the week hours are those of the next shift's week", late.weekHrs, 16.5);
  eq("the strip has five days from today", late.strip.map((d) => d.date), ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"]);
  eq("assigned counts shifts in the strip", late.assigned, 3);
  eq("nothing ahead", myUpcoming([], "m1", "2026-12-11", "09:00").next, null);
}

if (fail) process.exit(1);
console.log("schedule shifts ok");
