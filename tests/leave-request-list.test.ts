import { answerLine, canEditWaiting, canMove, canRetract, countByStatus, daysLeftAfterMove, filterRequests, moveText, newestFirst, openMoveOf, pageOf, waitingNeed } from "../src/lib/leave/request-list";

let failed = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const r = (id: string, member_id: string, status: "pending" | "approved" | "declined" | "cancelled", created: string, from = "2026-12-20") => ({ id, member_id, status, created_at: created, from_date: from });
const rows = [r("a", "m1", "pending", "2026-11-01"), r("b", "m2", "approved", "2026-11-05"), r("c", "m1", "approved", "2026-11-03"), r("d", "m1", "declined", "2026-10-01"), r("e", "m2", "cancelled", "2026-11-05", "2026-12-25")];

eq(newestFirst(rows).map((x) => x.id), ["e", "b", "c", "a", "d"], "newest first, later first day breaks a tie");
eq(filterRequests(rows, "all", "all").length, 5, "all people, all statuses");
eq(filterRequests(rows, "approved", "all").map((x) => x.id), ["b", "c"], "one status");
eq(filterRequests(rows, "all", "m1").map((x) => x.id), ["c", "a", "d"], "one person");
eq(filterRequests(rows, "approved", "m1").map((x) => x.id), ["c"], "one person and status");
eq(filterRequests(rows, "pending", "m2"), [], "nothing matches");
eq(countByStatus(rows, "all"), { all: 5, pending: 1, approved: 2, declined: 1, cancelled: 1 }, "counts for everybody");
eq(countByStatus(rows, "m2"), { all: 2, pending: 0, approved: 1, declined: 0, cancelled: 1 }, "counts follow the person");
eq(filterRequests(rows, "all", "all").length, countByStatus(rows, "all").all, "the count matches the list");

const many = Array.from({ length: 40 }, (_, i) => i);
eq([pageOf(many, 1).shown.length, pageOf(many, 1).more], [15, 25], "first page");
eq([pageOf(many, 3).shown.length, pageOf(many, 3).more], [40, 0], "last page shows everything");
eq(pageOf([], 1), { shown: [], more: 0 }, "empty");
eq(pageOf(many, 0).shown.length, 15, "pages never go below one");

const today = "2026-12-08";
const maria = { id: "m1", role: "employee" as const };
eq(canRetract({ status: "approved", member_id: "m1", from_date: today }, maria, today), true, "own approved request starting today");
eq(canRetract({ status: "approved", member_id: "m1", from_date: "2026-12-07" }, maria, today), false, "own request already started");
eq(canRetract({ status: "approved", member_id: "m2", from_date: "2026-12-20" }, maria, today), false, "someone else's");
eq(canRetract({ status: "approved", member_id: "m2", from_date: "2026-12-20" }, { id: "hr", role: "hr" }, today), true, "HR retracts anyone's upcoming one");
eq(canRetract({ status: "pending", member_id: "m1", from_date: "2026-12-20" }, maria, today), false, "a waiting one is cancelled, not retracted");
eq(canRetract({ status: "cancelled", member_id: "m1", from_date: "2026-12-20" }, { id: "o", role: "owner" }, today), false, "already cancelled");
eq(canEditWaiting({ status: "pending", member_id: "m1" }, maria), true, "own waiting request");
eq(canEditWaiting({ status: "pending", member_id: "m2" }, maria), false, "someone else's waiting request");
eq(canEditWaiting({ status: "pending", member_id: "m2" }, { id: "o", role: "owner" }), true, "owner edits anyone's");
eq(canEditWaiting({ status: "approved", member_id: "m1" }, maria), false, "an answered request cannot be edited");

eq(answerLine("approved", "Ana", "enjoy"), "Approved by Ana: enjoy", "approved with a note");
eq(answerLine("declined", null, null), "Declined", "no name, no note");
eq(answerLine("cancelled", "Ana", "x"), "Cancelled", "cancelled says only that");
eq(answerLine("pending", "Ana", "x"), "", "waiting has no answer");

// moving approved time off
type R = { id: string; member_id: string; status: "pending" | "approved" | "declined" | "cancelled"; from_date: string; from_part: "full" | "am" | "pm"; to_date: string; to_part: "full" | "am" | "pm"; mid_part?: "full" | "am" | "pm"; moves_request?: string | null };
const q = (id: string, status: R["status"], from: string, part: R["from_part"], moves: string | null = null, member = "m1"): R => ({ id, member_id: member, status, from_date: from, from_part: part, to_date: from, to_part: part, moves_request: moves });
const orig = q("o", "approved", "2026-12-16", "pm");
const move = q("mv", "pending", "2026-12-18", "pm", "o");
const list = [orig, move];
const mv_staff = { id: "hr", role: "hr" as const }, mv_owner = { id: "ow", role: "owner" as const }, mv_maria = { id: "m1", role: "employee" as const }, mv_jon = { id: "m2", role: "employee" as const }, mv_pia = { id: "ap", role: "approver" as const };
eq(openMoveOf(list, "o")?.id, "mv", "the waiting move of an original is found");
eq(openMoveOf([orig, { ...move, status: "declined" as const }], "o"), undefined, "a declined move is not open");
eq(canMove(orig, mv_maria, "2026-12-10", [orig]), true, "the person moves their own approved, upcoming request");
eq(canMove(orig, mv_maria, "2026-12-16", [orig]), true, "starting today counts");
eq(canMove(orig, mv_maria, "2026-12-17", [orig]), false, "not once it started");
eq([canMove(orig, mv_staff, "2026-12-10", [orig]), canMove(orig, mv_owner, "2026-12-10", [orig])], [true, true], "HR and the owner move anyone's");
eq([canMove(orig, mv_jon, "2026-12-10", [orig]), canMove(orig, mv_pia, "2026-12-10", [orig])], [false, false], "a colleague or an approver does not");
eq(canMove(orig, mv_maria, "2026-12-10", list), false, "not while a move is waiting");
eq([canMove(q("p", "pending", "2026-12-20", "full"), mv_maria, "2026-12-10", []), canMove(q("c", "cancelled", "2026-12-20", "full"), mv_maria, "2026-12-10", []), canMove(q("d", "declined", "2026-12-20", "full"), mv_maria, "2026-12-10", [])], [false, false, false], "only an approved request");
eq(moveText(move, list), "Move from Wed 16 Dec (afternoon) to Fri 18 Dec (afternoon)", "the move line names the old and the new dates with the part of the day");
eq(moveText(orig, list), null, "an ordinary request has no move line");
eq(moveText(move, [move]), null, "a move whose original is not in the list has no move line");
eq(moveText({ ...move, to_date: "2026-12-23", to_part: "pm", mid_part: "pm" }, list), "Move from Wed 16 Dec (afternoon) to Fri 18 Dec (afternoon) to Wed 23 Dec (afternoon) (every afternoon)", "a longer move shows the part of the days in between");
eq([daysLeftAfterMove(0, 3, 3), daysLeftAfterMove(10, 1, 0.5), daysLeftAfterMove(2, 1, 4)], [0, 10.5, -1], "days left after a move: available + original - new");
{
  const rows = [
    { id: "o", member_id: "m", status: "approved" as const, days: 0.5, moves_request: null },
    { id: "mv", member_id: "m", status: "pending" as const, days: 0.5, moves_request: "o" },
    { id: "n", member_id: "m", status: "pending" as const, days: 2, moves_request: null },
    { id: "x", member_id: "z", status: "pending" as const, days: 1, moves_request: null },
  ];
  eq(waitingNeed(rows, "m"), 2, "a waiting move of the same size adds nothing; a new request counts in full");
  eq(waitingNeed([rows[0], { ...rows[1], days: 2 }], "m"), 1.5, "a longer move only counts the extra days");
  eq(waitingNeed([rows[0], { ...rows[1], days: 0.25 }], "m"), 0, "a shorter move never counts below 0");
}
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("leave request list ok");
