// Runs migration_leave_1 and _2 on a real Postgres engine (PGlite): counting, balance checks, who may answer, cancelling, the team calendar.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [OWNER, HR, MARIA, JON, APPR, STRANGER, ADMIN] = [id(1), id(2), id(3), id(4), id(5), id(6), id(7)];
const NAMES: Record<string, string> = { [OWNER]: "owner", [HR]: "ana", [MARIA]: "maria", [JON]: "jon", [APPR]: "pia", [STRANGER]: "stranger", [ADMIN]: "admin" };
async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []): Promise<{ rows: T[]; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return { rows: (await db.query<T>(sql, params)).rows }; }
  catch (e) { return { rows: [], error: e instanceof Error ? e.message : String(e) }; }
  finally { await db.exec("reset role"); }
}
const admin = async (sql: string, params: unknown[] = []) => { await db.exec("reset role"); return (await db.query(sql, params)).rows as Record<string, unknown>[]; };
const code = (r: { error?: string }, c: string) => !!r.error && r.error.includes(c);

async function main() {
  await db.exec(readFileSync("tests/sharing/stub.sql", "utf8"));
  for (const u of Object.keys(NAMES)) {
    await admin("insert into auth.users (id, email) values ($1, $2)", [u, `${NAMES[u]}@example.com`]);
    await admin("insert into public.profiles (id, email, role) values ($1, $2, $3)", [u, `${NAMES[u]}@example.com`, u === ADMIN ? "admin" : "user"]);
  }
  await db.exec(readFileSync("supabase/migration_leave_1.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_leave_2.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_leave_2.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Consulting', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  const add = async (_u: string, email: string, role: string, extra: string) => (await as<{ id: string }>(OWNER, `select public.leave_add_member('${org}', '${email}', '${role}'${extra}) as id`)).rows[0]?.id;
  const std = ", false, false, false, true, null, current_date, 20, 0, 20";
  const apprId = await add(APPR, "pia@example.com", "approver", ", true, false, false, true, null, current_date, 20, 0, 20");
  const mariaId = await add(MARIA, "maria@example.com", "employee", `, false, false, false, true, '${apprId}', current_date, 20, 0, 20`);
  const jonId = await add(JON, "jon@example.com", "employee", std);
  await add(HR, "ana@example.com", "hr", std);
  for (const u of [APPR, MARIA, JON, HR]) await as(u, "select public.leave_claim_invites()");

  // a Wednesday holiday and a Friday closed day, in a week far enough ahead
  const MON = "2035-03-05";
  await as(OWNER, "insert into leave_holidays (org_id, holiday_date, name) values ($1, '2035-03-07', 'Holiday')", [org]);
  await as(HR, "insert into leave_closed_days (org_id, closed_date, part, name) values ($1, '2035-03-09', 'full', 'Company day')", [org]);

  const submit = (u: string, a: string, fp: string, b: string, tp: string, member: string | null = null) =>
    as<{ id: string }>(u, "select public.leave_submit_request($1, $2, $3, $4, $5, null, $6) as id", [org, a, fp, b, tp, member]);

  // counting: Mon, Tue, Thu count; Wed is a holiday and Fri a closed day
  const week = await submit(MARIA, MON, "full", "2035-03-09", "full");
  ok("a request is made", !week.error);
  eq("holiday and closed day are not counted", (await admin("select days::float as d, status from leave_requests where id = $1", [week.rows[0]?.id]))[0], { d: 3, status: "pending" });
  ok("overlapping days are refused", code(await submit(MARIA, "2035-03-08", "full", "2035-03-08", "full"), "overlap"));
  const half = await submit(MARIA, "2035-03-12", "am", "2035-03-12", "am");
  eq("a half day takes 0.5", (await admin("select days::float as d from leave_requests where id = $1", [half.rows[0]?.id]))[0], { d: 0.5 });
  ok("the other half of that day is free", !(await submit(MARIA, "2035-03-12", "pm", "2035-03-12", "pm")).error);
  ok("a weekend alone takes nothing", code(await submit(JON, "2035-03-10", "full", "2035-03-11", "full"), "no_days"));
  ok("a longer request cannot start in the morning", code(await submit(JON, "2035-03-13", "am", "2035-03-14", "full"), "bad_dates"));
  ok("a longer request cannot end in the afternoon", code(await submit(JON, "2035-03-13", "full", "2035-03-14", "pm"), "bad_dates"));
  ok("the past is refused for yourself", code(await submit(JON, "2020-03-02", "full", "2020-03-02", "full"), "past_date"));
  ok("more days than the balance is refused", code(await submit(JON, "2035-04-02", "full", "2035-06-29", "full"), "not_enough"));
  ok("a stranger cannot ask", !!(await submit(STRANGER, MON, "full", MON, "full")).error);
  ok("an employee cannot enter for others", code(await submit(JON, "2035-05-01", "full", "2035-05-01", "full", mariaId), "not_allowed"));
  ok("nobody can insert a request directly", !!(await as(JON, "insert into leave_requests (org_id, member_id, from_date, to_date, days) values ($1, $2, '2035-05-01', '2035-05-01', 1)", [org, jonId])).error);
  ok("the owner is off the schedule and cannot ask", code(await submit(OWNER, "2035-05-01", "full", "2035-05-01", "full"), "not_allowed"));

  // who sees what
  eq("Maria sees her own three", (await as(MARIA, "select count(*)::int as n from leave_requests")).rows[0], { n: 3 });
  eq("Jon sees none of Maria's", (await as(JON, "select count(*)::int as n from leave_requests")).rows[0], { n: 0 });
  eq("Maria's approver sees them", (await as(APPR, "select count(*)::int as n from leave_requests")).rows[0], { n: 3 });
  eq("the owner sees them", (await as(OWNER, "select count(*)::int as n from leave_requests")).rows[0], { n: 3 });
  eq("a stranger sees none", (await as(STRANGER, "select count(*)::int as n from leave_requests")).rows[0], { n: 0 });

  // answering
  ok("a colleague cannot answer", code(await as(JON, "select public.leave_decide_request($1, true)", [week.rows[0].id]), "not_allowed"));
  eq("three requests wait for the approver", (await as(APPR, "select public.leave_waiting($1) as n", [org])).rows[0], { n: 3 });
  eq("nothing waits for a colleague", (await as(JON, "select public.leave_waiting($1) as n", [org])).rows[0], { n: 0 });
  const calBefore = (await as(JON, "select count(*)::int as n from leave_team_calendar($1, '2035-03-01', '2035-03-31')", [org])).rows[0];
  eq("a pending request is not shown to colleagues", calBefore, { n: 0 });
  ok("the approver approves", !(await as(APPR, "select public.leave_decide_request($1, true)", [week.rows[0].id])).error);
  eq("the days come off the balance", (await admin("select sum(days)::float as n from leave_ledger where member_id = $1 and year = 2035", [mariaId]))[0], { n: 17 });
  ok("answering twice is refused", code(await as(APPR, "select public.leave_decide_request($1, true)", [week.rows[0].id]), "not_pending"));
  eq("a colleague now sees who is away", (await as(JON, "select count(*)::int as n from leave_team_calendar($1, '2035-03-01', '2035-03-31')", [org])).rows[0], { n: 1 });
  eq("the owner also sees the waiting half days", (await as(OWNER, "select count(*)::int as n from leave_team_calendar($1, '2035-03-01', '2035-03-31')", [org])).rows[0], { n: 3 });
  ok("the owner declines the half day", !(await as(OWNER, "select public.leave_decide_request($1, false, 'busy week')", [half.rows[0].id])).error);
  eq("a declined request takes nothing", (await admin("select count(*)::int as n from leave_ledger where ref = $1", [half.rows[0].id]))[0], { n: 0 });

  // an approver cannot answer their own; the owner can
  const own = await submit(APPR, "2035-05-07", "full", "2035-05-07", "full");
  ok("an approver cannot answer their own", code(await as(APPR, "select public.leave_decide_request($1, true)", [own.rows[0]?.id]), "not_allowed"));
  ok("the owner answers it", !(await as(OWNER, "select public.leave_decide_request($1, true)", [own.rows[0]?.id])).error);
  // someone with no approver can be answered by any approver
  const jonReq = await submit(JON, "2035-05-14", "full", "2035-05-14", "full");
  ok("any approver answers when nobody is assigned", !(await as(APPR, "select public.leave_decide_request($1, true)", [jonReq.rows[0]?.id])).error);

  // cancelling
  ok("a colleague cannot cancel", code(await as(JON, "select public.leave_cancel_request($1)", [week.rows[0].id]), "not_allowed"));
  ok("the person cancels an approved request that has not started", !(await as(MARIA, "select public.leave_cancel_request($1)", [week.rows[0].id])).error);
  eq("the days come back", (await admin("select sum(days)::float as n from leave_ledger where member_id = $1 and year = 2035", [mariaId]))[0], { n: 20 });
  ok("cancelling twice is refused", code(await as(MARIA, "select public.leave_cancel_request($1)", [week.rows[0].id]), "not_pending"));
  ok("HR cancels someone else's", !(await as(HR, "select public.leave_cancel_request($1)", [jonReq.rows[0].id])).error);
  eq("the days come back for Jon", (await admin("select sum(days)::float as n from leave_ledger where member_id = $1 and year = 2035", [jonId]))[0], { n: 20 });

  // HR enters for someone: instant, and marked as entered by HR
  const entered = await submit(HR, "2035-06-04", "full", "2035-06-05", "full", mariaId);
  ok("HR enters vacation for Maria", !entered.error);
  eq("it is approved at once and keeps who entered it", (await admin("select status, entered_by is not null as by from leave_requests where id = $1", [entered.rows[0]?.id]))[0], { status: "approved", by: true });
  ok("HR can enter days in the past for others", !(await submit(HR, "2034-06-05", "full", "2034-06-05", "full", mariaId)).error);

  // self-approve modes need the plan feature
  ok("self mode needs the feature", code(await as(OWNER, "update leave_orgs set approval_mode = 'self' where id = $1", [org]), "feature_off"));
  await as(ADMIN, "insert into leave_org_features (org_id, feature, enabled, source) values ($1, 'self_approve', true, 'admin')", [org]);
  ok("with the feature self mode is allowed", !(await as(OWNER, "update leave_orgs set approval_mode = 'mixed' where id = $1", [org])).error);
  const p1 = await submit(JON, "2035-07-02", "full", "2035-07-02", "full");
  eq("mixed: a person without the extra still waits", (await admin("select status from leave_requests where id = $1", [p1.rows[0]?.id]))[0], { status: "pending" });
  await as(OWNER, "select public.leave_update_member($1, null, null, null, true, null, null, false, null, null, null, null)", [jonId]);
  const p2 = await submit(JON, "2035-07-03", "full", "2035-07-03", "full");
  eq("mixed: a person who approves their own is approved at once", (await admin("select status from leave_requests where id = $1", [p2.rows[0]?.id]))[0], { status: "approved" });
  await admin("delete from leave_org_features where org_id = $1", [org]);
  const p3 = await submit(MARIA, "2035-07-10", "full", "2035-07-10", "full");
  eq("when the feature ends everyone waits again", (await admin("select status from leave_requests where id = $1", [p3.rows[0]?.id]))[0], { status: "pending" });

  // a request over New Year uses next year's days
  const ny = await submit(HR, "2035-12-31", "full", "2036-01-02", "full", jonId);
  ok("a request over New Year works", !ny.error);
  eq("each year gets its own line", (await admin("select year, days::float as d from leave_ledger where ref = $1 order by year", [ny.rows[0]?.id])), [{ year: 2035, d: -1 }, { year: 2036, d: -2 }]);

  // history is kept
  ok("requests are in the audit trail", Number((await admin("select count(*)::int as n from leave_audit where table_name = 'leave_requests'"))[0].n) > 5);
  eq("a removed business takes its requests with it", (await admin("delete from leave_orgs where id = $1 returning id", [org])).length, 1);
  eq("no request is left", (await admin("select count(*)::int as n from leave_requests"))[0], { n: 0 });

  if (fail) { console.error(`${fail} failed`); process.exit(1); }
  console.log("leave requests db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
