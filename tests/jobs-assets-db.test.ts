// Runs migration_jobs_7 (what you service). Original: migration_jobs_4 (after jobs_1): finishing a job with the owner's form, required fields, photos that belong to the job, the report, who may read it. Safe to run twice.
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
  for (const f of ["migration_schedule_1", "migration_jobs_1", "migration_jobs_2", "migration_jobs_3", "migration_jobs_4", "migration_jobs_5", "migration_jobs_7", "migration_jobs_8"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_8.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Pools', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  await admin("update public.leave_orgs set trade = 'pool' where id = $1", [org]);
  const mem = async (uid: string, who: string) => { await admin("insert into public.leave_members (org_id, user_id, email, role, status, joined_at) values ($1, $2, $3, 'employee', 'joined', now())", [org, uid, `${who}@example.com`]); return (await admin("select id from public.leave_members where org_id = $1 and user_id = $2", [org, uid]))[0].id as string; };
  const maria = await mem(MARIA, "maria"); await mem(JON, "jon");
  const c1 = (await admin("insert into public.job_clients (org_id, name) values ($1, 'Ana') returning id", [org]))[0].id as string;
  const c2 = (await admin("insert into public.job_clients (org_id, name) values ($1, 'Ben') returning id", [org]))[0].id as string;
  const other = (await as(STRANGER, "select public.leave_create_org('Other Co') as id")).rows[0].id as string;
  const oc = (await admin("insert into public.job_clients (org_id, name) values ($1, 'Zed') returning id", [other]))[0].id as string;

  const ins = (uid: string, o: string, c: string, label: string) => as<{ id: string }>(uid, "insert into public.job_assets (org_id, client_id, label, specs, access) values ($1, $2, $3, '{\"gallons\":\"15000\"}'::jsonb, 'Gate 4821') returning id", [o, c, label]);
  const a1 = await ins(OWNER, org, c1, "Main pool");
  ok("a manager adds one", !a1.error && !!a1.rows[0]?.id);
  ok("staff cannot add one", !!(await ins(MARIA, org, c1, "Sneaky")).error);
  ok("a stranger cannot add one", !!(await ins(STRANGER, org, c1, "Sneaky")).error);
  ok("an asset cannot point at another business's client", !!(await ins(OWNER, org, oc, "Wrong")).error);
  eq("staff cannot read the list directly", (await as(MARIA, "select id from public.job_assets")).rows.length, 0);
  eq("a manager can", (await as(OWNER, "select id from public.job_assets")).rows.length, 1);
  eq("nobody sees another business's assets", (await as(STRANGER, "select id from public.job_assets")).rows.length, 0);
  ok("an empty name is refused", !!(await as(OWNER, "insert into public.job_assets (org_id, client_id, label) values ($1, $2, '  ')", [org, c1])).error);

  const mkjob = async (client: string, asset: string | null) => (await admin("insert into public.jobs (org_id, client_id, kind, job_date, start_time, end_time, assigned_member_id, asset_id) values ($1, $2, 'service', current_date, '09:00', '10:00', $3, $4) returning id", [org, client, maria, asset]))[0].id as string;
  const j = await mkjob(c1, a1.rows[0].id);
  const info = await as<{ jobs_asset_of: { label: string; access: string } }>(MARIA, "select public.jobs_asset_of($1)", [j]);
  eq("the person on the job sees what it is and how to get in", [info.rows[0]?.jobs_asset_of?.label, info.rows[0]?.jobs_asset_of?.access], ["Main pool", "Gate 4821"]);
  ok("someone not on the job does not", !!(await as(JON, "select public.jobs_asset_of($1)", [j])).error);
  ok("a stranger does not", !!(await as(STRANGER, "select public.jobs_asset_of($1)", [j])).error);
  eq("a job with no asset gives nothing", (await as(OWNER, "select public.jobs_asset_of($1) as a", [await mkjob(c1, null)])).rows[0].a, null);
  await admin("insert into public.jobs (org_id, client_id, kind, job_date, start_time, end_time) values ($1, $2, 'service', current_date, '11:00', '12:00')", [org, c2]);
  let wrong = ""; try { await mkjob(c2, a1.rows[0].id); } catch (e) { wrong = String(e); }
  ok("a job cannot use another client's asset", /not_allowed/.test(wrong));
  eq("the job list carries the asset", (await as<{ asset_id: string | null }>(OWNER, "select asset_id from public.jobs_list($1, current_date - 1, current_date + 1) where id = $2", [org, j])).rows[0]?.asset_id, a1.rows[0].id);
  await as(OWNER, "delete from public.job_assets where id = $1", [a1.rows[0].id]);
  eq("deleting an asset keeps the job", (await admin("select asset_id from public.jobs where id = $1", [j]))[0].asset_id, null);
  for (let i = 0; i < 30; i++) await admin("insert into public.job_assets (org_id, client_id, label) values ($1, $2, $3)", [org, c2, `P${i}`]);
  ok("at most 30 per client", /too_many_assets/.test(await admin("insert into public.job_assets (org_id, client_id, label) values ($1, $2, 'one more')", [org, c2]).then(() => "", (e) => String(e))));
  ok("signed-out cannot ask", await db.exec("reset role; set role anon;").then(() => db.query("select public.jobs_asset_of($1)", [j])).then(() => false, () => true));
  await db.exec("reset role");

  if (fail) process.exit(1);
  console.log("jobs assets db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
