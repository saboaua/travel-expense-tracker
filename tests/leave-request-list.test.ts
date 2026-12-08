import { answerLine, canEditWaiting, canRetract, countByStatus, filterRequests, newestFirst, pageOf } from "../src/lib/leave/request-list";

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
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("leave request list ok");
