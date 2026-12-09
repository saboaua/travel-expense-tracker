import { describeAudit, isLedgerNoise, type AuditRow } from "../src/lib/leave/audit";

let failed = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const ctx = { member: (id: unknown) => (id === "m1" ? "Maria" : "Someone"), actor: (u: string | null) => (u === "u1" ? "Ana" : "The system") };
const row = (table_name: string, action: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null, actor_id: string | null = "u1"): AuditRow => ({ id: "x", actor_id, table_name, action, before, after, created_at: "2026-01-01T00:00:00Z" });
const d = (r: AuditRow) => describeAudit(r, ctx);

eq(d(row("leave_members", "INSERT", null, { email: "tom@x.com", role: "employee" })).text, "Ana added tom as Employee", "member added");
eq(d(row("leave_members", "UPDATE", { status: "joined" }, { status: "removed", email: "tom@x.com" })).text, "Ana removed tom", "member removed");
eq(d(row("leave_members", "UPDATE", { role: "employee" }, { role: "hr", email: "tom@x.com" })).text, "Ana changed tom to HR", "role changed");
eq(d(row("leave_requests", "INSERT", null, { member_id: "m1", from_date: "2026-03-05", from_part: "full", to_date: "2026-03-05", to_part: "full", days: 1, status: "pending" }, null)).text, "Maria asked for Thu 5 Mar (1 day)", "request");
eq(d(row("leave_requests", "UPDATE", { status: "pending" }, { member_id: "m1", from_date: "2026-03-05", from_part: "am", to_date: "2026-03-05", to_part: "am", status: "approved" })).text, "Thu 5 Mar (morning) for Maria: approved by Ana", "request approved");
eq(d(row("leave_requests", "UPDATE", { member_id: "m1", status: "pending", from_date: "2026-03-05", from_part: "full", to_date: "2026-03-05", to_part: "full", days: 1 }, { member_id: "m1", status: "pending", from_date: "2026-03-05", from_part: "full", to_date: "2026-03-06", to_part: "full", days: 2 })).text, "Ana changed Maria's request to Thu 5 Mar to Fri 6 Mar (2 days)", "request changed");
eq(d(row("leave_sick", "UPDATE", { status: "reported" }, { member_id: "m1", from_date: "2026-03-05", to_date: "2026-03-05", status: "dismissed" })).text, "Sick leave for Maria: not confirmed by Ana", "sick dismissed");
eq(d(row("leave_ledger", "INSERT", null, { member_id: "m1", kind: "adjust", days: -2 })).text, "Ana adjusted Maria's days by --2 days".replace("--", "-"), "adjustment");
eq(d(row("leave_ledger", "INSERT", null, { member_id: "m1", kind: "bonus", days: 1 }, null)).text, "Bonus added for Maria (1 day)", "bonus by the system");
eq(d(row("leave_holidays", "DELETE", { name: "Easter" }, null)).text, "Ana removed the holiday Easter", "holiday removed");
eq(isLedgerNoise(row("leave_ledger", "INSERT", null, { kind: "taken" })), true, "taken lines are noise");
eq(isLedgerNoise(row("leave_ledger", "INSERT", null, { kind: "adjust" })), false, "adjustments are not");
for (const r of [row("leave_sick", "INSERT", null, { member_id: "m1", from_date: "2026-03-05", to_date: "2026-03-05", status: "reported", note: "flu and fever" }), row("leave_requests", "INSERT", null, { member_id: "m1", from_date: "2026-03-05", to_date: "2026-03-05", days: 1, status: "pending", note: "dentist" })]) {
  eq(/flu|fever|dentist/.test(d(r).text), false, "notes never appear in the history");
}
const oldReq = { id: "o1", member_id: "m1", from_date: "2026-03-04", from_part: "pm", to_date: "2026-03-04", to_part: "pm", status: "approved" };
const newReq = { id: "n1", member_id: "m1", from_date: "2026-03-06", from_part: "pm", to_date: "2026-03-06", to_part: "pm", days: 0.5, moves_request: "o1" };
const mctx = { ...ctx, request: (id: unknown) => (id === "o1" ? oldReq : null) };
eq(describeAudit(row("leave_requests", "UPDATE", { ...newReq, status: "pending" }, { ...newReq, status: "approved" }), mctx).text, "Ana moved Maria's vacation from Wed 4 Mar (afternoon) to Fri 6 Mar (afternoon)", "a move that was approved names the old and the new dates");
eq(describeAudit(row("leave_requests", "INSERT", null, { ...newReq, status: "approved" }), mctx).text, "Ana moved Maria's vacation from Wed 4 Mar (afternoon) to Fri 6 Mar (afternoon)", "a move approved at once reads the same");
eq(d(row("leave_requests", "UPDATE", { ...newReq, status: "pending" }, { ...newReq, status: "approved" })).text, "Ana moved Maria's vacation to Fri 6 Mar (afternoon)", "without the original the text names the new dates only");
eq(d(row("leave_requests", "INSERT", null, { ...newReq, status: "pending" }, null)).text, "Maria asked to move vacation to Fri 6 Mar (afternoon) (0.5 days)", "a waiting move");
eq(d(row("leave_requests", "UPDATE", { ...newReq, status: "pending" }, { ...newReq, status: "declined" })).text, "Fri 6 Mar (afternoon) for Maria: declined by Ana", "a declined move is an ordinary decline");
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("leave audit ok");
