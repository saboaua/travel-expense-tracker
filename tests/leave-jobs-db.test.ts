// Runs migrations 1-3 on a real Postgres engine (PGlite): sick leave, company closed days, new-year days, carry-forward and the half-year bonus.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [OWNER, HR, MARIA, JON, PIA, STRANGER, TOM] = [id(1), id(2), id(3), id(4), id(5), id(6), id(7)];
const NAMES: Record<string, string> = { [OWNER]: "owner", [HR]: "ana", [MARIA]: "maria", [JON]: "jon", [PIA]: "pia", [STRANGER]: "stranger", [TOM]: "tom" };
async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []): Promise<{ rows: T[]; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return { rows: (await db.query<T>(sql, params)).rows }; }
  catch (e) { return { rows: [], error: e instanceof Error ? e.message : String(e) }; }
  finally { await db.exec("reset role"); }
}
const admin = async (sql: string, params: unknown[] = []) => { await db.exec("reset role"); return (await db.query(sql, params)).rows as Record<string, unknown>[]; };
const code = (r: { error?: string }, c: string) => !!r.error && r.error.includes(c);
const monday = (y: number, m: number) => { const d = new Date(Date.UTC(y, m - 1, 1)); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function main() {
  await db.exec(readFileSync("tests/sharing/stub.sql", "utf8"));
  for (const u of Object.keys(NAMES)) {
    await admin("insert into auth.users (id, email) values ($1, $2)", [u, `${NAMES[u]}@example.com`]);
    await admin("insert into public.profiles (id, email, role) values ($1, $2, 'user')", [u, `${NAMES[u]}@example.com`]);
  }
  for (const f of ["1", "2", "3", "4", "4"]) await db.exec(readFileSync(`supabase/migration_leave_${f}.sql`, "utf8")); // the last one twice: safe to run again

  await admin("update leave_settings set free_places = 20 where id = 1");
  const org = (await as(OWNER, "select public.leave_create_org('Harbor Consulting', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  const add = async (email: string, role: string, approver: string | null, start: string) =>
    (await as<{ id: string }>(OWNER, "select public.leave_add_member($1, $2, $3, $4, false, false, true, $5, $6::date, 20, 0, 20) as id", [org, email, role, role === "approver", approver, start])).rows[0]?.id;
  const piaId = await add("pia@example.com", "approver", null, "2020-01-01");
  const mariaId = await add("maria@example.com", "employee", piaId ?? null, "2020-01-01");
  const jonId = await add("jon@example.com", "employee", null, "2020-01-01");
  const hrId = await add("ana@example.com", "hr", null, "2020-01-01");
  for (const u of [PIA, MARIA, JON, HR]) await as(u, "select public.leave_claim_invites()");
  const sum = async (member: string | undefined, year: number, kind?: string) =>
    Number((await admin(`select coalesce(sum(days), 0)::float as n from leave_ledger where member_id = $1 and year = $2 ${kind ? "and kind = '" + kind + "'" : ""}`, [member, year]))[0].n);

  // ---- company closed days come off everyone once
  const mon = monday(2039, 3), sat = addDays(mon, 5), tue = addDays(mon, 1), wed = addDays(mon, 2);
  await as(HR, "insert into leave_closed_days (org_id, closed_date, part, name) values ($1, $2, 'full', 'Company day')", [org, mon]);
  eq("everyone on the schedule loses a day", [await sum(mariaId, 2039, "closed"), await sum(jonId, 2039, "closed"), await sum(piaId, 2039, "closed"), await sum(hrId, 2039, "closed")], [-1, -1, -1, -1]);
  eq("the owner is off the schedule and loses nothing", Number((await admin("select count(*)::int as n from leave_ledger m join leave_members x on x.id = m.member_id where x.role = 'owner' and m.kind = 'closed'"))[0].n), 0);
  await as(HR, "insert into leave_closed_days (org_id, closed_date, part, name) values ($1, $2, 'am', 'Half day')", [org, tue]);
  eq("a half closed day takes half a day", await sum(mariaId, 2039, "closed"), -1.5);
  await as(HR, "insert into leave_closed_days (org_id, closed_date, part, name) values ($1, $2, 'full', 'Weekend')", [org, sat]);
  eq("a weekend closed day takes nothing", await sum(mariaId, 2039, "closed"), -1.5);
  await as(HR, "insert into leave_holidays (org_id, holiday_date, name) values ($1, $2, 'Holiday')", [org, tue]);
  eq("a holiday on a closed day takes it back", await sum(mariaId, 2039, "closed"), -1);
  await as(HR, "delete from leave_holidays where org_id = $1", [org]);
  eq("and it returns when the holiday goes", await sum(mariaId, 2039, "closed"), -1.5);
  await as(HR, "delete from leave_closed_days where org_id = $1 and part = 'am'", [org]);
  eq("deleting a closed day gives it back", await sum(mariaId, 2039, "closed"), -1);
  const late = await add("tom@example.com", "employee", null, "2020-01-01");
  eq("someone added later is charged for future closed days too", await sum(late, 2039, "closed"), -1);
  await admin("delete from leave_closed_days where org_id = $1", [org]);
  eq("no closed days, no deductions", Number((await admin("select count(*)::int as n from leave_ledger where kind = 'closed'"))[0].n), 0);
  void wed;

  // ---- sick leave
  const sick = (u: string, a: string, fp: string, b: string, tp: string, member: string | null = null) =>
    as<{ id: string }>(u, "select public.leave_report_sick($1, $2, $3, $4, $5, null, $6) as id", [org, a, fp, b, tp, member]);
  const s1 = await sick(MARIA, "2026-04-06", "full", "2026-04-07", "full");
  ok("a person reports their own sick days", !s1.error);
  eq("it waits for confirmation and does not touch vacation", [(await admin("select status, days::float as d from leave_sick where id = $1", [s1.rows[0]?.id]))[0], await sum(mariaId, 2026, "taken")], [{ status: "reported", d: 2 }, 0]);
  ok("a day ahead cannot be reported", code(await sick(MARIA, "2099-01-05", "full", "2099-01-05", "full"), "future_sick"));
  ok("a weekend alone is refused", code(await sick(JON, "2026-04-04", "full", "2026-04-05", "full"), "no_days"));
  ok("the same days twice are refused", code(await sick(MARIA, "2026-04-07", "full", "2026-04-07", "full"), "overlap"));
  ok("half days work", !(await sick(MARIA, "2026-04-08", "pm", "2026-04-08", "pm")).error);
  ok("a colleague cannot report for someone else", code(await sick(JON, "2026-04-09", "full", "2026-04-09", "full", mariaId), "not_allowed"));
  ok("a stranger cannot report", !!(await sick(STRANGER, "2026-04-09", "full", "2026-04-09", "full")).error);
  eq("Jon cannot read Maria's report", (await as(JON, "select count(*)::int as n from leave_sick")).rows[0], { n: 0 });
  eq("her approver can", (await as(PIA, "select count(*)::int as n from leave_sick")).rows[0], { n: 2 });
  eq("two reports wait for the approver", (await as(PIA, "select public.leave_sick_waiting($1) as n", [org])).rows[0], { n: 2 });
  eq("a colleague is told only that she is away", (await as(JON, "select distinct kind from leave_team_sick($1, '2026-04-01', '2026-04-30')", [org])).rows, [{ kind: "away" }]);
  eq("the approver sees it as sick", (await as(PIA, "select distinct kind from leave_team_sick($1, '2026-04-01', '2026-04-30')", [org])).rows, [{ kind: "sick" }]);
  ok("a colleague cannot confirm", code(await as(JON, "select public.leave_confirm_sick($1, true)", [s1.rows[0].id]), "not_allowed"));
  ok("she cannot confirm her own", code(await as(MARIA, "select public.leave_confirm_sick($1, true)", [s1.rows[0].id]), "not_allowed"));
  const jonSick = await sick(HR, "2026-03-02", "full", "2026-03-03", "full", jonId);
  eq("HR entering it for someone confirms it at once", (await admin("select status from leave_sick where id = $1", [jonSick.rows[0]?.id]))[0], { status: "confirmed" });
  ok("a report can be taken back while unconfirmed", !(await as(MARIA, "select public.leave_cancel_sick($1)", [(await sick(MARIA, "2026-04-14", "full", "2026-04-14", "full")).rows[0]?.id])).error);
  ok("a confirmed one cannot be taken back", code(await as(HR, "select public.leave_cancel_sick($1)", [jonSick.rows[0].id]), "not_pending"));
  ok("nobody writes sick rows directly", !!(await as(JON, "insert into leave_sick (org_id, member_id, from_date, to_date, days) values ($1, $2, '2026-04-01', '2026-04-01', 1)", [org, jonId])).error);

  // ---- new year: days and carry-forward (limit 10), then the bonus is paid after the carry is worked out
  await as(OWNER, "update leave_orgs set carry_limit = 10 where id = $1", [org]);
  await admin("insert into leave_ledger (org_id, member_id, year, kind, days) values ($1, $2, 2025, 'allowance', 20), ($1, $2, 2025, 'taken', -12), ($1, $3, 2025, 'allowance', 20)", [org, mariaId, jonId]);
  await admin("select public.leave_jobs_for($1, '2026-01-05')", [org]);
  eq("everyone gets this year's days", await sum(piaId, 2026, "allowance"), 20);
  eq("unused days carry in, including the bonus paid for the half before", await sum(mariaId, 2026, "carry"), 9);
  eq("up to the limit", await sum(jonId, 2026, "carry"), 10);
  eq("someone with only that bonus carries it", await sum(piaId, 2026, "carry"), 1);
  eq("last half-year's bonus lands in the new year", [await sum(piaId, 2026, "bonus"), await sum(jonId, 2025, "bonus")], [1, 1]);
  const before = Number((await admin("select count(*)::int as n from leave_ledger"))[0].n);
  await admin("select public.leave_jobs_for($1, '2026-01-05')", [org]);
  eq("running again changes nothing", Number((await admin("select count(*)::int as n from leave_ledger"))[0].n), before);

  // ---- the mid-year bonus: Jan-Jun with no sick leave. Confirmed sick means none; a waiting report holds it.
  await admin("select public.leave_jobs_for($1, '2026-07-02')", [org]);
  eq("no sick leave: bonus", [await sum(piaId, 2026, "bonus"), await sum(hrId, 2026, "bonus")], [2, 2]);
  eq("confirmed sick leave: no bonus for the half", await sum(jonId, 2026, "bonus"), 1);
  eq("a waiting report holds the bonus", await sum(mariaId, 2026, "bonus"), 1);
  ok("the approver dismisses the report", !(await as(PIA, "select public.leave_confirm_sick($1, false)", [s1.rows[0].id])).error);
  const half = (await admin("select id from leave_sick where member_id = $1 and from_part = 'pm'", [mariaId]))[0].id;
  ok("and the half day", !(await as(PIA, "select public.leave_confirm_sick($1, false)", [half])).error);
  await admin("select public.leave_jobs_for($1, '2026-07-10')", [org]);
  eq("once nothing is waiting the bonus is released", await sum(mariaId, 2026, "bonus"), 2);
  // later confirmed sick leave in that half takes the bonus back, once
  const s2 = await sick(MARIA, "2026-05-11", "full", "2026-05-11", "full");
  ok("a later report is confirmed", !(await as(PIA, "select public.leave_confirm_sick($1, true)", [s2.rows[0]?.id])).error);
  eq("the bonus is taken back", await sum(mariaId, 2026, "bonus"), 1);
  await admin("select public.leave_jobs_for($1, '2026-07-20')", [org]);
  eq("and not paid again", await sum(mariaId, 2026, "bonus"), 1);
  // joiners qualify only if they started on or before the first day of the half
  const late2 = await add("zed@example.com", "employee", null, "2026-08-01");
  const early = await add("kim@example.com", "employee", null, "2026-02-01");
  await admin("select public.leave_jobs_for($1, '2027-01-04')", [org]);
  eq("started mid-half: no bonus for that half", await sum(early, 2026, "bonus"), 0);
  eq("started after the half: nothing", [await sum(late2, 2026, "bonus"), await sum(late2, 2027, "bonus")], [0, 0]);
  eq("the July-December bonus goes into the new year", [await sum(piaId, 2027, "bonus"), await sum(hrId, 2027, "bonus"), await sum(early, 2027, "bonus")], [1, 1, 1]);
  eq("it is not part of what carries (carry is worked out first)", await sum(hrId, 2027, "carry"), 10);
  await as(OWNER, "update leave_orgs set carry_limit = null where id = $1", [org]);
  eq("the bonus stays out of the carry with no limit too", await sum(piaId, 2027, "carry"), 10);

  // ---- undoing a confirmed sick report gives the bonus back, unless other sick days cover the half
  const s3 = await sick(HR, "2026-05-18", "full", "2026-05-18", "full", mariaId); // second confirmed report in the same half
  ok("a colleague cannot reopen one", code(await as(JON, "select public.leave_reopen_sick($1)", [s2.rows[0].id]), "not_allowed"));
  ok("an approver cannot either", code(await as(PIA, "select public.leave_reopen_sick($1)", [s2.rows[0].id]), "not_allowed"));
  ok("HR reopens the first", !(await as(HR, "select public.leave_reopen_sick($1)", [s2.rows[0].id])).error);
  eq("another confirmed report still covers the half, so the bonus stays taken back", await sum(mariaId, 2026, "bonus"), 1);
  ok("HR reopens the second", !(await as(HR, "select public.leave_reopen_sick($1)", [s3.rows[0]?.id])).error);
  eq("nothing covers the half now: the bonus comes back", await sum(mariaId, 2026, "bonus"), 2);
  ok("reopening twice is refused", code(await as(HR, "select public.leave_reopen_sick($1)", [s3.rows[0].id]), "not_pending"));

  // ---- export: owner, HR and the Can export extra, and only with the feature
  ok("export is part of a plan", code(await as(OWNER, "select public.leave_export($1, 2026)", [org]), "export_off"));
  await admin("insert into leave_org_features (org_id, feature, enabled, source) values ($1, 'export', true, 'admin')", [org]);
  const ex = await as<{ leave_export: { people: { name: string; left: number; sick: number | null }[]; sick_included: boolean; sick: unknown[] } }>(HR, "select public.leave_export($1, 2026)", [org]);
  ok("HR exports", !ex.error);
  eq("one row per person on the schedule", ex.rows[0]?.leave_export.people.map((p) => p.name).sort(), ["ana", "jon", "kim", "maria", "pia", "tom", "zed"]);
  eq("sick days are included for HR", ex.rows[0]?.leave_export.sick_included, true);
  ok("a plain employee cannot export", code(await as(JON, "select public.leave_export($1, 2026)", [org]), "not_allowed"));
  await as(OWNER, "select public.leave_update_member($1, null, null, true, null, null, null, false, null, null, null, null)", [jonId]);
  const jx = await as<{ leave_export: { sick_included: boolean; sick: unknown[]; people: { sick: number | null }[] } }>(JON, "select public.leave_export($1, 2026)", [org]);
  ok("with the Can export extra an employee can", !jx.error);
  eq("but gets no sick leave", [jx.rows[0]?.leave_export.sick_included, jx.rows[0]?.leave_export.sick, jx.rows[0]?.leave_export.people.every((p) => p.sick === null)], [false, [], true]);

  // ---- who can run the jobs
  ok("a stranger cannot run them", code(await as(STRANGER, "select public.leave_run_jobs($1)", [org]), "not_allowed"));
  ok("a member can", !(await as(MARIA, "select public.leave_run_jobs($1)", [org])).error);
  ok("nobody calls the all-business job from the app", !!(await as(HR, "select public.leave_run_all()")).error);
  eq("the daily job covers every business", Number((await admin("select public.leave_run_all() as n"))[0].n), 1);
  ok("sick history is in the audit trail", Number((await admin("select count(*)::int as n from leave_audit where table_name = 'leave_sick'"))[0].n) > 5);

  if (fail) { console.error(`${fail} failed`); process.exit(1); }
  console.log("leave jobs db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
