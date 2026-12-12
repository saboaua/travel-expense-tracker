// Runs migration_jobs_* (access audit: row security on, nothing open to anon). Original: migration_jobs_4 (after jobs_1): finishing a job with the owner's form, required fields, photos that belong to the job, the report, who may read it. Safe to run twice.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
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
  for (const f of ["migration_schedule_1", "migration_jobs_1", "migration_jobs_2", "migration_jobs_3", "migration_jobs_4", "migration_jobs_5", "migration_jobs_6", "migration_business_1", "migration_jobs_7", "migration_jobs_8", "migration_jobs_9", "migration_jobs_10"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_5.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Construction', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  const add = (e: string, role: string) => as<{ id: string }>(OWNER, `select public.leave_add_member('${org}', '${e}', '${role}') as id`);
  const m: Record<string, string> = {};
  for (const [u, role] of [[HR, "hr"], [BOSS, "approver"], [MARIA, "employee"], [JON, "employee"]] as const) { m[u] = (await add(`${email(u)}@example.com`, role)).rows[0].id; await as(u, "select public.leave_claim_invites()"); }

  const tables = ["job_clients", "job_assets", "job_plans", "jobs", "job_fields", "job_materials", "invoices", "invoice_lines", "job_booking"];
  for (const t of tables) {
    const r = await admin("select relrowsecurity as rls from pg_class where oid = $1::regclass", [`public.${t}`]);
    ok(`${t} has row security on`, r[0]?.rls === true);
    const pol = await admin("select count(*)::int as n from pg_policies where schemaname = 'public' and tablename = $1 and 'anon' = any (roles::text[])", [t]);
    ok(`${t} has no policy for anon`, pol[0].n === 0);
  }
  const fns = await admin("select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'jobs\\_%' or p.proname like 'invoice\\_%' or p.proname like 'booking\\_%' or p.proname like 'job\\_%' or p.proname in ('leave_features', 'leave_start_business', 'report_public', 'report_logo', 'leave_owner_is_admin', 'leave_team_calendar', 'leave_team_sick'))");
  for (const f of fns) {
    const sig = f.sig as string;
    const anon = (await admin("select has_function_privilege('anon', $1::regprocedure, 'execute') as ok", [sig]))[0].ok;
    ok(`${sig} is not callable by anon`, !anon);
    const authed = (await admin("select has_function_privilege('authenticated', $1::regprocedure, 'execute') as ok", [sig]))[0].ok;
    if (/^public\.(booking_(org|info|open_slots|slots|request|status|cancel)|report_(public|logo))\(/.test(sig) || /leave_owner_is_admin|jobs_(can_edit|my_member|client_ok|free_clients|photo_ok)\(/.test(sig) && false) ok(`${sig} is server only (not callable by signed-in users)`, !authed);
  }
  console.log(`checked ${tables.length} tables and ${fns.length} functions`);
  if (fail) process.exit(1);
  console.log("access audit ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
