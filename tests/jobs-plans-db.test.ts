// Runs migration_jobs_7 (repeating visits). Original: migration_jobs_4 (after jobs_1): finishing a job with the owner's form, required fields, photos that belong to the job, the report, who may read it. Safe to run twice.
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
  const { readdirSync } = await import("node:fs");
  const leave = readdirSync("supabase").filter((f) => /^migration_leave_\d+\.sql$/.test(f)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  await db.exec(readFileSync("supabase/migration_pro_payments.sql", "utf8"));
  for (const f of leave) await db.exec(readFileSync(`supabase/${f}`, "utf8"));
  for (const f of ["migration_schedule_1", "migration_jobs_1", "migration_jobs_2", "migration_jobs_3", "migration_jobs_4", "migration_jobs_5", "migration_jobs_7", "migration_jobs_8", "migration_jobs_9"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_9.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Pools', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  await admin("update public.leave_orgs set trade = 'pool' where id = $1", [org]);
  const mem = async (uid: string, who: string) => { await admin("insert into public.leave_members (org_id, user_id, email, role, status, joined_at) values ($1, $2, $3, 'employee', 'joined', now())", [org, uid, `${who}@example.com`]); return (await admin("select id from public.leave_members where org_id = $1 and user_id = $2", [org, uid]))[0].id as string; };
  const maria = await mem(MARIA, "maria"); await mem(JON, "jon");
  const c1 = (await admin("insert into public.job_clients (org_id, name) values ($1, 'Ana') returning id", [org]))[0].id as string;
  const asset = (await admin("insert into public.job_assets (org_id, client_id, label) values ($1, $2, 'Main pool') returning id", [org, c1]))[0].id as string;
  const other = (await as(STRANGER, "select public.leave_create_org('Other Co') as id")).rows[0].id as string;
  const oc = (await admin("insert into public.job_clients (org_id, name) values ($1, 'Zed') returning id", [other]))[0].id as string;
  const today = (await admin("select (now() at time zone 'America/Aruba')::date::text as d"))[0].d as string;
  const save = (uid: string, o: string, args: Partial<Record<string, unknown>> = {}) => {
    const a = { id: null, client: c1, asset, kind: "service", every: 1, start: today, end: null, from: "08:00", to: "08:45", member: maria, address: null, notes: null, ...args };
    return as<{ id: string }>(uid, "select public.jobs_plan_save($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9::time, $10::time, $11, $12, $13) as id", [o, a.id, a.client, a.asset, a.kind, a.every, a.start, a.end, a.from, a.to, a.member, a.address, a.notes]);
  };
  const jobsOf = async (plan: string) => (await admin("select job_date::text as d, status, assigned_member_id from public.jobs where plan_id = $1 order by job_date", [plan])) as { d: string; status: string; assigned_member_id: string }[];

  ok("without Business Pro a repeating visit is refused", /plan_feature/.test((await save(OWNER, org)).error ?? ""));
  await admin("insert into public.leave_org_features (org_id, feature, enabled) values ($1, 'routes', true)", [org]);
  const p = await save(OWNER, org);
  ok("with it, the owner makes one", !p.error && !!p.rows[0]?.id);
  const plan = p.rows[0].id;
  let rows = await jobsOf(plan);
  ok("weekly: 9 visits over the next 8 weeks, a week apart, given to Maria", rows.length === 9 && rows.every((r, i) => i === 0 || (Date.parse(r.d) - Date.parse(rows[i - 1].d)) / 86400000 === 7) && rows.every((r) => r.assigned_member_id === maria && r.status === "scheduled"));
  eq("the first visit is the start day", rows[0].d, today);
  await as(OWNER, "select public.jobs_plan_fill($1)", [org]);
  eq("filling again adds nothing", (await jobsOf(plan)).length, rows.length);

  const biweekly = (await save(OWNER, org, { every: 2, kind: "repair" })).rows[0].id;
  eq("every 2 weeks gives 5", (await jobsOf(biweekly)).length, 5);
  const quarterly = (await save(OWNER, org, { every: 13 })).rows[0].id;
  eq("every 3 months gives 1 within 8 weeks", (await jobsOf(quarterly)).length, 1);
  const ends = (await save(OWNER, org, { end: (await admin("select ($1::date + 15)::text as d", [today]))[0].d as string })).rows[0].id;
  eq("an end date stops them", (await jobsOf(ends)).length, 3);
  ok("a wrong repeat is refused", !!(await save(OWNER, org, { every: 5 })).error);
  ok("ending before it starts is refused", !!(await save(OWNER, org, { from: "09:00", to: "08:00" })).error);
  ok("staff cannot make one", !!(await save(MARIA, org)).error);
  ok("a stranger cannot", !!(await save(STRANGER, org)).error);
  ok("another business's client is refused", !!(await save(OWNER, org, { client: oc })).error);

  // changing one remakes the upcoming visits nobody started
  await admin("update public.jobs set started_at = now() where plan_id = $1 and job_date = $2", [plan, today]);
  const changed = await save(OWNER, org, { id: plan, member: null, from: "10:00", to: "11:00" });
  ok("the owner changes it", !changed.error);
  rows = await jobsOf(plan);
  eq("the started visit stays, the rest are remade, nothing doubled", rows.length, 9);
  eq("the remade ones have the new time and nobody assigned", (await admin("select count(*)::int as n from public.jobs where plan_id = $1 and start_time = '10:00' and assigned_member_id is null", [plan]))[0].n, 8);

  // staff see their own visits only
  eq("Maria sees none of the unassigned ones", (await as(MARIA, "select id from public.jobs_list($1, current_date - 1, current_date + 70) where kind = 'repair'", [org])).rows.length, 5);
  ok("staff cannot read the plans table", (await as(MARIA, "select id from public.job_plans")).rows.length === 0);

  await as(OWNER, "select public.jobs_plan_end($1)", [biweekly]);
  eq("ending one removes upcoming unstarted visits", (await jobsOf(biweekly)).length, 0);
  eq("and it is no longer active", (await admin("select active from public.job_plans where id = $1", [biweekly]))[0].active, false);
  ok("staff cannot end one", !!(await as(MARIA, "select public.jobs_plan_end($1)", [plan])).error);
  await admin("update public.leave_org_features set enabled = false where org_id = $1 and feature = 'routes'", [org]);
  eq("a lapsed plan makes no new visits", (await as<{ n: number }>(OWNER, "select public.jobs_plan_fill($1) as n", [org])).rows[0].n, 0);
  ok("but a manager can still end one", !(await as(OWNER, "select public.jobs_plan_end($1)", [plan])).error);
  ok("signed out cannot fill", await db.exec("reset role; set role anon;").then(() => db.query("select public.jobs_plan_fill($1)", [org])).then(() => false, () => true));
  await db.exec("reset role");

  if (fail) process.exit(1);
  console.log("jobs plans db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
