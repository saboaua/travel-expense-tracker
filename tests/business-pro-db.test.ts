// Runs migration_jobs_5 (Business Pro audit). Original: migration_jobs_4 (after jobs_1): finishing a job with the owner's form, required fields, photos that belong to the job, the report, who may read it. Safe to run twice.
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
  for (const f of ["migration_schedule_1", "migration_jobs_1", "migration_jobs_2", "migration_jobs_3", "migration_jobs_4", "migration_jobs_5"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_5.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Construction', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  const add = (e: string, role: string) => as<{ id: string }>(OWNER, `select public.leave_add_member('${org}', '${e}', '${role}') as id`);
  const m: Record<string, string> = {};
  for (const [u, role] of [[HR, "hr"], [BOSS, "approver"], [MARIA, "employee"], [JON, "employee"]] as const) { m[u] = (await add(`${email(u)}@example.com`, role)).rows[0].id; await as(u, "select public.leave_claim_invites()"); }

  const feats = async (u: string, o: string) => (await as<{ f: Record<string, unknown> }>(u, `select public.leave_features('${o}') as f`)).rows[0]?.f;
  const mat = (u: string, o: string, n = "Pipe") => as(u, `insert into job_materials (org_id, name, price) values ('${o}', '${n}', 5)`);
  const free = await feats(OWNER, org);
  eq("a free business has no Pro features, the free number of places", [free.invoicing, free.booking, free.jobs_unlimited, free.export, free._places], [false, false, false, false, 4]);
  ok("a stranger cannot ask", !!(await as(STRANGER, `select public.leave_features('${org}')`)).error);
  eq("an employee may ask (screens need it)", (await feats(MARIA, org)).invoicing, false);
  ok("a free business cannot add a material", !!(await mat(OWNER, org)).error);

  // a plan held on the owner's account counts everywhere, the database and the screen
  await admin("insert into leave_owner_plans (user_id, plan_name, businesses, seats) values ($1, 'Pro', 2, 25)", [OWNER]);
  const viaAccount = await feats(OWNER, org);
  eq("an account plan turns the features on", [viaAccount.invoicing, viaAccount.booking, viaAccount._places], [true, true, 25]);
  ok("and a material can be added", !(await mat(OWNER, org)).error);
  await admin("delete from leave_owner_plans where user_id = $1", [OWNER]);
  eq("when the plan goes, they go", (await feats(OWNER, org)).invoicing, false);
  ok("existing materials can still be changed and removed", (await as(OWNER, "update job_materials set name = 'Pipe 2' returning id")).rows.length === 1 && (await as(OWNER, "delete from job_materials returning id")).rows.length === 1);

  // the app admin has everything, in the businesses they own
  await admin("update profiles set role = 'admin' where id = $1", [OWNER]);
  const adm = await feats(OWNER, org);
  eq("an admin's business has every feature and plenty of places", [Object.entries(adm).filter(([k]) => k !== "_places").every(([, v]) => v === true), adm._places], [true, 1000]);
  eq("a member of an admin's business sees them too", (await feats(MARIA, org)).booking, true);
  ok("an admin adds a material", !(await mat(OWNER, org, "Elbow")).error);
  ok("an admin may own many businesses", (await admin("select public.leave_owner_cap($1) as c", [OWNER]))[0].c === 1000);
  await admin("insert into leave_org_features (org_id, feature, enabled) values ($1, 'booking', false)", [org]);
  eq("a switch for one business still wins", [(await feats(OWNER, org)).booking, (await feats(OWNER, org)).invoicing], [false, true]);
  const other = (await as(STRANGER, "select public.leave_create_org('Other Co') as id")).rows[0].id as string;
  eq("a business of someone else is not affected", (await feats(STRANGER, other)).invoicing, false);

  if (fail) process.exit(1);
  console.log("business pro audit ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
