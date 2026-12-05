// Staff list rules on a real Postgres engine (PGlite): extra days for years of service, leave taken before the app, and the sections the owner gives HR.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [OWNER, HR, MARIA, STRANGER] = [id(1), id(2), id(3), id(4)];
const NAMES: Record<string, string> = { [OWNER]: "owner", [HR]: "ana", [MARIA]: "maria", [STRANGER]: "stranger" };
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
    await admin("insert into public.profiles (id, email, role) values ($1, $2, 'user')", [u, `${NAMES[u]}@example.com`]);
  }
  await db.exec("create table public.plan_payments (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), period text, amount numeric, status text default 'pending')");
  for (const f of ["1", "2", "3", "4", "5", "7", "8", "8"]) await db.exec(readFileSync(`supabase/migration_leave_${f}.sql`, "utf8")); // the last one twice: safe to run again
  await admin("update leave_settings set free_places = 20 where id = 1");
  const year = Number((await admin("select extract(year from now())::int as y"))[0].y);

  const org = (await as(OWNER, "select public.leave_create_org('Harbor', 'AW', 'UTC', false) as id")).rows[0].id as string;
  const add = async (email: string, role: string) => (await as<{ id: string }>(OWNER, "select public.leave_add_member($1, $2, $3, false, false, false, true, null, '2015-01-01'::date, 20, 0, 20) as id", [org, email, role])).rows[0]?.id;
  const hrId = await add("ana@example.com", "hr"); const mariaId = await add("maria@example.com", "employee");
  for (const u of [HR, MARIA]) await as(u, "select public.leave_claim_invites()");
  await admin("select public.leave_jobs_for($1, null)", [org]);
  const sum = async (member: string | undefined, y: number, kind?: string) => Number((await admin(`select coalesce(sum(days), 0)::float as n from leave_ledger where member_id = $1 and year = $2 ${kind ? "and kind = '" + kind + "'" : ""}`, [member, y]))[0].n);
  const base = await sum(mariaId, year);

  // ---- HR sections: everything on by default, only the owner changes them
  eq("HR starts with every section", (await admin("select hr_sections from leave_orgs where id = $1", [org]))[0].hr_sections, ["people", "staff", "import", "holidays", "notices", "history", "settings"]);
  ok("HR can add a person by default", !!(await as(HR, "select public.leave_add_member($1, 'tom@example.com', 'employee')", [org])).rows.length);
  ok("HR cannot change what HR can open", code(await as(HR, "update leave_orgs set hr_sections = array['people'] where id = $1", [org]), "not_allowed"));
  ok("an unknown section is refused", !!(await as(OWNER, "update leave_orgs set hr_sections = array['everything'] where id = $1", [org])).error);
  ok("the owner switches sections off for HR", !(await as(OWNER, "update leave_orgs set hr_sections = array['staff','import','history'] where id = $1", [org])).error);
  ok("without People, HR cannot add", code(await as(HR, "select public.leave_add_member($1, 'zed@example.com', 'employee')", [org]), "not_allowed"));
  ok("without People, HR cannot remove", code(await as(HR, "select public.leave_remove_member($1)", [mariaId]), "not_allowed"));
  ok("without Holidays, HR cannot add a holiday", !!(await as(HR, "insert into leave_holidays (org_id, holiday_date, name) values ($1, '2040-05-01', 'Labour Day')", [org])).error);
  ok("without Settings, HR cannot rename the business", (await as(HR, "update leave_orgs set name = 'Other' where id = $1 returning id", [org])).rows.length === 0);
  ok("with History, HR can read the log", (await as(HR, "select 1 from leave_audit where org_id = $1", [org])).rows.length > 0);
  ok("the owner always can", !(await as(OWNER, "insert into leave_holidays (org_id, holiday_date, name) values ($1, '2040-05-01', 'Labour Day')", [org])).error);
  ok("with Staff, HR can change days", !(await as(HR, "select public.leave_update_member($1, p_year => $2::int, p_allowance => 22, p_days_per_year => 22)", [mariaId, year])).error);
  eq("the allowance changed", await sum(mariaId, year, "allowance"), 22);
  ok("with only Staff, HR cannot change a role", code(await as(HR, "select public.leave_update_member($1, p_role => 'view')", [mariaId]), "not_allowed"));
  ok("a stranger has no sections", code(await as(STRANGER, "select public.leave_enter_history($1, $2::int, 1, 0)", [mariaId, year - 1]), "not_allowed"));

  // ---- extra days for years of service: from a year, every year after
  ok("HR sets 2 extra days from this year", !(await as(HR, "select public.leave_set_extra($1, 2, $2::int)", [mariaId, year])).error);
  eq("this year has the extra line", await sum(mariaId, year, "extra"), 2);
  eq("the balance grew by it", await sum(mariaId, year), base + (22 - 20) + 2);
  await admin("select public.leave_jobs_for($1, null)", [org]); await admin("select public.leave_jobs_for($1, null)", [org]);
  eq("running the job again adds nothing", await sum(mariaId, year, "extra"), 2);
  await admin("select public.leave_jobs_for($1, ($2 || '-01-05')::date)", [org, year + 1]);
  eq("next year gets the extra days by itself", await sum(mariaId, year + 1, "extra"), 2);
  ok("HR cannot give themselves extra days", code(await as(HR, "select public.leave_set_extra($1, 5, $2::int)", [hrId, year]), "not_allowed"));
  ok("half days are fine", !(await as(OWNER, "select public.leave_set_extra($1, 2.5, $2::int)", [mariaId, year])).error);
  eq("this year follows the change", await sum(mariaId, year, "extra"), 2.5);
  ok("a third of a day is refused", code(await as(OWNER, "select public.leave_set_extra($1, 2.3, $2::int)", [mariaId, year]), "bad_days"));
  ok("starting next year gives nothing this year", !(await as(OWNER, "select public.leave_set_extra($1, 3, $2::int)", [mariaId, year + 5])).error);
  eq("no extra line this year", await sum(mariaId, year, "extra"), 0);
  ok("a missing start year is refused", code(await as(OWNER, "select public.leave_set_extra($1, 3, null)", [mariaId]), "bad_year"));
  await as(OWNER, "select public.leave_set_extra($1, 0, null)", [mariaId]);
  eq("zero removes it", [await sum(mariaId, year, "extra"), (await admin("select extra_days::float as d, extra_from from leave_members where id = $1", [mariaId]))[0].d], [0, 0]);

  // ---- leave taken before the app
  const before = await sum(mariaId, year);
  ok("HR enters 9 vacation days and 3 sick days for this year", !(await as(HR, "select public.leave_enter_history($1, $2::int, 9, 3, 'From the paper list')", [mariaId, year])).error);
  eq("vacation comes off the balance", await sum(mariaId, year), before - 9);
  eq("the sick days are kept", (await admin("select sick_days::float as s from leave_history where member_id = $1 and year = $2", [mariaId, year]))[0].s, 3);
  await as(HR, "select public.leave_enter_history($1, $2::int, 5, 3)", [mariaId, year]);
  eq("entering again replaces, it does not add", await sum(mariaId, year), before - 5);
  ok("an earlier year can be entered", !(await as(HR, "select public.leave_enter_history($1, $2::int, 12, 2)", [mariaId, year - 1])).error);
  ok("next year cannot", code(await as(HR, "select public.leave_enter_history($1, $2::int, 1, 0)", [mariaId, year + 1]), "bad_year"));
  ok("a negative number cannot", code(await as(HR, "select public.leave_enter_history($1, $2::int, -1, 0)", [mariaId, year]), "bad_days"));
  ok("an employee cannot enter history", code(await as(MARIA, "select public.leave_enter_history($1, $2::int, 0, 0)", [mariaId, year]), "not_allowed"));
  ok("an employee sees their own history", (await as(MARIA, "select 1 from leave_history where member_id = $1", [mariaId])).rows.length === 2);
  ok("nobody writes history directly", !!(await as(HR, "insert into leave_history (org_id, member_id, year) values ($1, $2, 2001)", [org, mariaId])).error);

  // ---- a sheet of many people
  const imp = (await as<{ r: { saved: number; errors: { row: number; error: string }[] } }>(HR, "select public.leave_import_history($1, $2::jsonb) as r", [org, JSON.stringify([
    { email: "MARIA@example.com", year: year - 2, vacation: 14, sick: 1 }, { email: "nobody@example.com", year: year - 2, vacation: 1, sick: 0 }, { email: "maria@example.com", year: year + 3, vacation: 1, sick: 0 }, { email: "maria@example.com", year: year - 3, vacation: 2.25, sick: 0 },
  ])])).rows[0].r;
  eq("one row saved", imp.saved, 1);
  eq("three refused with a reason", imp.errors.map((e) => [e.row, e.error]), [[2, "not_found"], [3, "bad_year"], [4, "bad_days"]]);
  ok("a stranger cannot import", code(await as(STRANGER, "select public.leave_import_history($1, '[]'::jsonb)", [org]), "not_allowed"));
  ok("too many rows are refused", code(await as(OWNER, "select public.leave_import_history($1, $2::jsonb)", [org, JSON.stringify(Array.from({ length: 501 }, () => ({})))]), "bad_rows"));
  await as(OWNER, "update leave_orgs set hr_sections = array['staff','history'] where id = $1", [org]);
  ok("without Import, HR cannot import", code(await as(HR, "select public.leave_import_history($1, '[]'::jsonb)", [org]), "not_allowed"));
  ok("but Staff still lets HR enter one person", !(await as(HR, "select public.leave_enter_history($1, $2::int, 1, 0)", [mariaId, year - 1])).error);

  await as(OWNER, "update leave_orgs set hr_sections = array['staff'] where id = $1", [org]);
  ok("without History, HR cannot read the log", (await as(HR, "select 1 from leave_audit where org_id = $1", [org])).rows.length === 0);

  // ---- the real start date
  const patId = (await as<{ id: string }>(OWNER, "select public.leave_add_member($1, 'pat@example.com', 'employee', false, false, false, true, null, '2015-01-01'::date, 20, 0, 20) as id", [org])).rows[0]?.id;
  await as(OWNER, "update leave_orgs set hr_sections = array['people','staff','import','holidays','notices','history','settings'] where id = $1", [org]);
  ok("HR sets the date someone joined today", !(await as(HR, "select public.leave_set_start($1, current_date)", [patId])).error);
  const expected = Number((await admin("select round(20 * ((make_date($1::int + 1, 1, 1) - current_date)::numeric / (make_date($1::int + 1, 1, 1) - make_date($1::int, 1, 1))) * 2) / 2 as n", [year]))[0].n);
  eq("a person who joined today gets the rest of the year", await sum(patId, year, "allowance"), expected);
  ok("HR sets the real start date", !(await as(HR, "select public.leave_set_start($1, ($2 || '-03-01')::date)", [patId, String(year - 5)])).error);
  eq("the full year is given", await sum(patId, year, "allowance"), 20);
  ok("a future date is refused", code(await as(OWNER, "select public.leave_set_start($1, current_date + 30)", [patId]), "bad_date"));
  ok("HR cannot change their own date", code(await as(HR, "select public.leave_set_start($1, '2010-01-01')", [hrId]), "not_allowed"));
  ok("an employee cannot", code(await as(MARIA, "select public.leave_set_start($1, '2010-01-01')", [mariaId]), "not_allowed"));

  if (fail) { console.error(`${fail} failed`); process.exit(1); }
  console.log("leave staff db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
