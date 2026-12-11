// Runs migration_schedule_1 on a real Postgres engine (PGlite): who may edit, who reads what, names for employees, publish, copy week (paid), safe to run twice.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [OWNER, HR, BOSS, MARIA, JON, STRANGER] = [id(1), id(2), id(3), id(4), id(5), id(6)];
const email = (u: string) => ({ [OWNER]: "owner", [HR]: "ana", [BOSS]: "boss", [MARIA]: "maria", [JON]: "jon" } as Record<string, string>)[u] ?? "stranger";
async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []): Promise<{ rows: T[]; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return { rows: (await db.query<T>(sql, params)).rows }; }
  catch (e) { return { rows: [], error: e instanceof Error ? e.message : String(e) }; }
  finally { await db.exec("reset role"); }
}
const admin = async (sql: string, params: unknown[] = []) => { await db.exec("reset role"); return (await db.query(sql, params)).rows as Record<string, unknown>[]; };

async function main() {
  await db.exec(readFileSync("tests/sharing/stub.sql", "utf8"));
  await db.exec("alter table public.profiles add column if not exists last_name text");
  for (const u of [OWNER, HR, BOSS, MARIA, JON, STRANGER]) {
    await admin("insert into auth.users (id, email) values ($1, $2)", [u, `${email(u)}@example.com`]);
    await admin("insert into public.profiles (id, email, role, first_name) values ($1, $2, 'user', $3)", [u, `${email(u)}@example.com`, u === MARIA ? "Maria" : null]);
  }
  for (const f of ["migration_leave_1", "migration_leave_9"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_schedule_1.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_schedule_1.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Construction', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  const add = (e: string, role: string) => as<{ id: string }>(OWNER, `select public.leave_add_member('${org}', '${e}', '${role}') as id`);
  const m: Record<string, string> = {};
  for (const [u, role] of [[HR, "hr"], [BOSS, "approver"], [MARIA, "employee"], [JON, "employee"]] as const) { m[u] = (await add(`${email(u)}@example.com`, role)).rows[0].id; await as(u, "select public.leave_claim_invites()"); }
  const ownerMember = (await admin("select id from leave_members where org_id = $1 and role = 'owner'", [org]))[0].id as string;

  const shift = (who: string, d: string, kind = "office") => `insert into schedule_shifts (org_id, member_id, shift_date, start_time, end_time, kind, place) values ('${org}', '${who}', '${d}', '08:00', '16:00', '${kind}', 'Harbour Tower') returning id`;

  // who may edit: owner, HR and approver
  ok("the owner adds a shift", !(await as(OWNER, shift(m[MARIA], "2026-12-14"))).error);
  ok("HR adds a shift", !(await as(HR, shift(m[MARIA], "2026-12-15", "site"))).error);
  ok("an approver (manager) adds a shift", !(await as(BOSS, shift(m[JON], "2026-12-14", "remote"))).error);
  ok("an employee cannot add a shift", !!(await as(MARIA, shift(m[MARIA], "2026-12-16"))).error);
  ok("a stranger cannot add a shift", !!(await as(STRANGER, shift(m[MARIA], "2026-12-16"))).error);
  ok("a shift needs a kind that exists", !!(await as(OWNER, shift(m[MARIA], "2026-12-16", "moon"))).error);
  ok("start and end cannot be the same", !!(await as(OWNER, `insert into schedule_shifts (org_id, member_id, shift_date, start_time, end_time) values ('${org}', '${m[MARIA]}', '2026-12-17', '08:00', '08:00')`)).error);

  // a person from another business cannot be put on this schedule
  const other = (await as(STRANGER, "select public.leave_create_org('Other Co') as id")).rows[0].id as string;
  const otherMember = (await admin("select id from leave_members where org_id = $1", [other]))[0].id as string;
  ok("a person of another business cannot be scheduled here", !!(await as(OWNER, shift(otherMember, "2026-12-14"))).error);

  // drafts are for managers; employees read published shifts only, with names
  eq("a manager reads the drafts", (await as(HR, "select count(*)::int as n from schedule_week('" + org + "', '2026-12-14', '2026-12-20')")).rows[0], { n: 3 });
  eq("an employee reads nothing while it is all draft", (await as(MARIA, "select count(*)::int as n from schedule_week('" + org + "', '2026-12-14', '2026-12-20')")).rows[0], { n: 0 });
  ok("an employee cannot publish", !!(await as(MARIA, `select public.schedule_publish('${org}', '2026-12-14', '2026-12-20', true)`)).error);
  eq("a manager publishes the week", (await as(BOSS, `select public.schedule_publish('${org}', '2026-12-14', '2026-12-20', true) as n`)).rows[0], { n: 3 });
  const seen = (await as(MARIA, "select who, kind, published from schedule_week('" + org + "', '2026-12-14', '2026-12-20') order by shift_date, who")).rows;
  eq("an employee sees the whole business schedule with names", seen.map((r) => r.who), ["Maria", "jon", "Maria"]);
  eq("and direct table reads only show published shifts", (await as(MARIA, "select count(*)::int as n from schedule_shifts")).rows[0], { n: 3 });
  await admin("update schedule_shifts set published = false where shift_date = '2026-12-15'");
  eq("a draft stays hidden from an employee", (await as(JON, "select count(*)::int as n from schedule_shifts")).rows[0], { n: 2 });
  eq("a stranger sees nothing", (await as(STRANGER, "select count(*)::int as n from schedule_shifts")).rows[0], { n: 0 });
  ok("a stranger cannot call the week", !!(await as(STRANGER, "select * from schedule_week('" + org + "', '2026-12-14', '2026-12-20')")).error);
  ok("a week is at most two months", !!(await as(OWNER, "select * from schedule_week('" + org + "', '2026-01-01', '2026-12-31')")).error);

  // employees cannot change or delete
  eq("an employee's update changes nothing", (await as(MARIA, "update schedule_shifts set place = 'Home' returning id")).rows.length, 0);
  eq("an employee's delete removes nothing", (await as(MARIA, "delete from schedule_shifts returning id")).rows.length, 0);
  eq("a manager changes a shift", (await as(BOSS, "update schedule_shifts set place = 'Dock 4' where shift_date = '2026-12-15' returning id")).rows.length, 1);

  // people for the form
  eq("managers get the people list, without view-only", (await as(BOSS, `select who from schedule_people('${org}') order by who`)).rows.map((r) => r.who), ["Maria", "ana", "boss", "jon"]);
  ok("an employee cannot read the people list", !!(await as(MARIA, `select * from schedule_people('${org}')`)).error);
  void ownerMember;

  // copying a week is a paid feature
  ok("copying a week needs the plan", String((await as(OWNER, `select public.schedule_copy_week('${org}', '2026-12-14', '2026-12-21')`)).error).includes("plan_feature"));
  await admin("update leave_org_plans set plan = 'paid', source = 'paid' where org_id = $1", [org]);
  eq("a paid business copies the week as drafts", (await as(OWNER, `select public.schedule_copy_week('${org}', '2026-12-14', '2026-12-21') as n`)).rows[0], { n: 3 });
  eq("the copies are drafts a week later", (await admin("select count(*)::int as n from schedule_shifts where shift_date between '2026-12-21' and '2026-12-27' and not published"))[0], { n: 3 });
  eq("copying again adds nothing twice", (await as(OWNER, `select public.schedule_copy_week('${org}', '2026-12-14', '2026-12-21') as n`)).rows[0], { n: 0 });
  ok("an employee cannot copy", !!(await as(MARIA, `select public.schedule_copy_week('${org}', '2026-12-14', '2026-12-28')`)).error);
  ok("the same week is refused", String((await as(OWNER, `select public.schedule_copy_week('${org}', '2026-12-14', '2026-12-14')`)).error).includes("same_week"));

  // an admin can switch the feature on for a free business (the check constraint knows the new key)
  let keyOk = true;
  try { await admin("insert into leave_org_features (org_id, feature, enabled) values ($1, 'schedule_tools', true) on conflict (org_id, feature) do update set enabled = true", [org]); } catch { keyOk = false; }
  ok("the new feature key is allowed", keyOk);
  eq("and it switches the feature on", (await admin("select public.leave_feature_on($1, 'schedule_tools') as on", [org]))[0], { on: true });

  if (fail) process.exit(1);
  console.log("schedule db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
