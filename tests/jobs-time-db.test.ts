// Runs migration_jobs_7 (job start times). Original: migration_jobs_4 (after jobs_1): finishing a job with the owner's form, required fields, photos that belong to the job, the report, who may read it. Safe to run twice.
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
  for (const f of ["migration_schedule_1", "migration_jobs_1", "migration_jobs_2", "migration_jobs_3", "migration_jobs_4", "migration_jobs_5", "migration_jobs_7"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_7.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Construction', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  await admin("update public.leave_orgs set trade = 'ac' where id = $1", [org]);
  const add = async (uid: string, who: string, role: string) => { await admin("insert into public.leave_members (org_id, user_id, email, role, status, joined_at) values ($1, $2, $3, $4, 'joined', now())", [org, uid, `${who}@example.com`, role]); return (await admin("select id from public.leave_members where org_id = $1 and user_id = $2", [org, uid]))[0].id as string; };
  const maria = await add(MARIA, "maria", "employee");
  await add(JON, "jon", "employee");
  const client = (await admin("insert into public.job_clients (org_id, name, phone, address) values ($1, 'Ana', '297 555 1234', 'Palm Beach 12') returning id", [org]))[0].id as string;
  const mk = async (status = "scheduled") => (await admin("insert into public.jobs (org_id, client_id, kind, job_date, start_time, end_time, assigned_member_id, status) values ($1, $2, 'service', current_date, '09:00', '10:00', $3, $4) returning id", [org, client, maria, status]))[0].id as string;

  const j = await mk();
  const r1 = await as<{ jobs_start: string }>(MARIA, "select public.jobs_start($1)", [j]);
  ok("the person it was given to can start it", !r1.error && !!r1.rows[0]?.jobs_start);
  const t1 = (await admin("select started_at from public.jobs where id = $1", [j]))[0].started_at as Date;
  await as(MARIA, "select public.jobs_start($1)", [j]);
  eq("starting twice keeps the first time", ((await admin("select started_at from public.jobs where id = $1", [j]))[0].started_at as Date).getTime(), t1.getTime());
  ok("someone else's job cannot be started", !!(await as(JON, "select public.jobs_start($1)", [j])).error);
  ok("a stranger cannot start it", !!(await as(STRANGER, "select public.jobs_start($1)", [j])).error);
  ok("a manager can start it", !(await as(OWNER, "select public.jobs_start($1)", [await mk()])).error);
  ok("a cancelled job cannot be started", /job_not_open/.test((await as(OWNER, "select public.jobs_start($1)", [await mk("cancelled")])).error ?? ""));
  ok("a finished job cannot be started", !!(await as(OWNER, "select public.jobs_start($1)", [await mk("done")])).error);

  const list = await as<{ started_at: string | null; done_at: string | null; id: string }>(MARIA, "select id, started_at, done_at from public.jobs_list($1, current_date - 1, current_date + 1)", [org]);
  ok("the list carries the start time", list.rows.find((x) => x.id === j)?.started_at != null);
  await as(MARIA, "select public.jobs_finish($1, '{}'::jsonb, null)", [j]);
  const after = await as<{ started_at: string | null; done_at: string | null; id: string }>(MARIA, "select id, started_at, done_at from public.jobs_list($1, current_date - 1, current_date + 1)", [org]);
  const row = after.rows.find((x) => x.id === j);
  ok("finishing records when, next to when it started", !!row?.started_at && !!row?.done_at);
  ok("the old list columns still work", (await as(MARIA, "select client_name, who, source from public.jobs_list($1, current_date - 1, current_date + 1)", [org])).rows.length >= 1);
  ok("not callable by a signed-out person", await db.exec("reset role; set role anon;").then(() => db.query("select public.jobs_start($1)", [j])).then(() => false, () => true));
  await db.exec("reset role");

  if (fail) process.exit(1);
  console.log("jobs time db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
