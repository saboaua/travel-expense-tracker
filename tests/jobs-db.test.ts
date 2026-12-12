// Runs migration_jobs_1 on a real Postgres engine (PGlite): who manages jobs and clients, what an employee sees, the free client limit, safe to run twice.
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
  await db.exec(readFileSync("supabase/migration_schedule_1.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_1.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_1.sql", "utf8")); // twice is fine
  await db.exec(readFileSync("supabase/migration_jobs_6.sql", "utf8")); // the access clean-up changes nothing a person can do

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Construction', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  const add = (e: string, role: string) => as<{ id: string }>(OWNER, `select public.leave_add_member('${org}', '${e}', '${role}') as id`);
  const m: Record<string, string> = {};
  for (const [u, role] of [[HR, "hr"], [BOSS, "approver"], [MARIA, "employee"], [JON, "employee"]] as const) { m[u] = (await add(`${email(u)}@example.com`, role)).rows[0].id; await as(u, "select public.leave_claim_invites()"); }

  const client = (name: string, o = org) => `insert into job_clients (org_id, name, phone) values ('${o}', '${name}', '+297 555 0101')`;
  ok("the owner adds a client", !(await as(OWNER, client("Maria Croes"))).error);
  ok("HR adds a client", !(await as(HR, client("Hotel Aruba Sun"))).error);
  ok("an approver adds a client", !(await as(BOSS, client("J. Henriquez"))).error);
  ok("an employee cannot add a client", !!(await as(MARIA, client("Nope"))).error);
  ok("a stranger cannot add a client", !!(await as(STRANGER, client("Nope"))).error);
  ok("a client needs a name", !!(await as(OWNER, "insert into job_clients (org_id, name) values ('" + org + "', '   ')")).error);
  const cid = (n: string) => admin("select id from job_clients where name = $1", [n]).then((r) => r[0].id as string);
  const maria = await cid("Maria Croes");
  const hotel = await cid("Hotel Aruba Sun");

  const job = (c: string, who: string | null, d: string, kind = "install") => `insert into jobs (org_id, client_id, kind, job_date, start_time, end_time, assigned_member_id) values ('${org}', '${c}', '${kind}', '${d}', '08:30', '10:30', ${who ? `'${who}'` : "null"})`;
  ok("the owner adds a job", !(await as(OWNER, job(maria, m[MARIA], "2026-12-14"))).error);
  ok("a manager adds a job", !(await as(BOSS, job(hotel, m[JON], "2026-12-15", "service"))).error);
  ok("an unassigned job is fine", !(await as(HR, job(maria, null, "2026-12-16", "repair"))).error);
  ok("an employee cannot add a job", !!(await as(MARIA, job(maria, m[MARIA], "2026-12-17"))).error);
  ok("a job ends after it starts", !!(await as(OWNER, `insert into jobs (org_id, client_id, kind, job_date, start_time, end_time) values ('${org}', '${maria}', 'x', '2026-12-18', '10:00', '09:00')`)).error);
  ok("a job needs a status that exists", !!(await as(OWNER, `insert into jobs (org_id, client_id, kind, job_date, start_time, end_time, status) values ('${org}', '${maria}', 'x', '2026-12-18', '09:00', '10:00', 'maybe')`)).error);

  // another business's client or person cannot be used here
  const other = (await as(STRANGER, "select public.leave_create_org('Other Co') as id")).rows[0].id as string;
  ok("a client of another business cannot be used", !!(await as(OWNER, job(await (async () => { await as(STRANGER, client("Foreign", other)); return cid("Foreign"); })(), null, "2026-12-14"))).error);
  const otherMember = (await admin("select id from leave_members where org_id = $1", [other]))[0].id as string;
  ok("a person of another business cannot be assigned", !!(await as(OWNER, job(maria, otherMember, "2026-12-14"))).error);

  // what each person sees
  const list = (u: string) => as<{ client_name: string; who: string | null; kind: string }>(u, `select client_name, who, kind from jobs_list('${org}', '2026-12-01', '2026-12-31') order by job_date, start_time`);
  eq("a manager sees every job", (await list(HR)).rows.length, 3);
  eq("the list names the client and who does it", (await list(OWNER)).rows[0], { client_name: "Maria Croes", who: "Maria", kind: "install" });
  eq("an employee sees only their own job", (await list(MARIA)).rows, [{ client_name: "Maria Croes", who: "Maria", kind: "install" }]);
  eq("a stranger sees only the clients of their own business", (await as(STRANGER, `select name from job_clients`)).rows, [{ name: "Foreign" }]);
  ok("a stranger cannot call the list", !!(await as(STRANGER, `select * from jobs_list('${org}', '2026-12-01', '2026-12-31')`)).error);
  eq("an employee reads the client of their own job", (await as(MARIA, "select name from job_clients")).rows, [{ name: "Maria Croes" }]);
  eq("an employee reads their own job in the table", (await as(MARIA, "select count(*)::int as n from jobs")).rows[0], { n: 1 });
  eq("an employee's update changes nothing", (await as(MARIA, "update jobs set status = 'done' returning id")).rows.length, 0);
  eq("an employee's delete removes nothing", (await as(MARIA, "delete from jobs returning id")).rows.length, 0);
  ok("a client with jobs cannot be deleted", !!(await as(OWNER, `delete from job_clients where id = '${maria}'`)).error);
  eq("a manager changes a job", (await as(BOSS, "update jobs set status = 'done' where kind = 'service' returning id")).rows.length, 1);

  // the fields the person in the field fills in, and finishing a job
  const fld = (label: string, kind: string | null = "install") => `insert into job_fields (org_id, kind, label, field_type) values ('${org}', ${kind ? `'${kind}'` : "null"}, '${label}', 'text')`;
  ok("the owner makes a field", !(await as(OWNER, fld("Gas pressure"))).error);
  ok("a manager makes a field for every job type", !(await as(BOSS, fld("Anything to report?", null))).error);
  ok("an employee cannot make a field", !!(await as(MARIA, fld("Nope"))).error);
  eq("an employee reads the fields", (await as(MARIA, "select count(*)::int as n from job_fields")).rows[0], { n: 2 });
  ok("a stranger cannot read the fields", (await as(STRANGER, "select * from job_fields")).rows.length === 0);
  ok("a field type must exist", !!(await as(OWNER, `insert into job_fields (org_id, label, field_type) values ('${org}', 'x', 'magic')`)).error);
  const mariaJob = (await admin("select id from jobs where assigned_member_id = $1", [m[MARIA]]))[0].id as string;
  ok("the person it is given to cannot finish someone else's job", !!(await as(MARIA, `select public.jobs_finish('${(await admin("select id from jobs where assigned_member_id = $1", [m[JON]]))[0].id}', '{}', 'x')`)).error);
  ok("the person it is given to finishes their job with comments", !(await as(MARIA, `select public.jobs_finish('${mariaJob}', '{"gas": "140 psi"}', '  Replaced the filter.  ')`)).error);
  eq("the answers, comments and status are saved", (await admin("select status, answers, work_notes, done_at is not null as done from jobs where id = $1", [mariaJob]))[0], { status: "done", answers: { gas: "140 psi" }, work_notes: "Replaced the filter.", done: true });
  ok("a stranger cannot finish a job", !!(await as(STRANGER, `select public.jobs_finish('${mariaJob}', '{}', 'x')`)).error);

  // the trade is the owner's
  ok("an employee cannot set the trade", !!(await as(MARIA, `select public.jobs_set_trade('${org}', 'ac')`)).error);
  ok("HR cannot set the trade", !!(await as(HR, `select public.jobs_set_trade('${org}', 'ac')`)).error);
  ok("the owner sets the trade", !(await as(OWNER, `select public.jobs_set_trade('${org}', 'ac')`)).error);
  eq("and it is saved", (await admin("select trade from leave_orgs where id = $1", [org]))[0], { trade: "ac" });
  ok("a trade must be on the list", !!(await as(OWNER, `select public.jobs_set_trade('${org}', 'moon')`)).error);

  // the free plan holds 10 clients
  for (let i = 4; i <= 10; i++) ok(`client ${i} fits the free plan`, !(await as(OWNER, client(`Client ${i}`))).error);
  eq("ten clients so far", (await admin("select count(*)::int as n from job_clients where org_id = $1", [org]))[0], { n: 10 });
  ok("the eleventh needs Business Pro", String((await as(OWNER, client("Client 11"))).error).includes("client_limit"));
  await admin("update job_clients set archived = true where name = 'Client 10'");
  ok("an archived client frees a place", !(await as(OWNER, client("Client 11"))).error);
  ok("bringing an archived client back needs a place too", String((await as(OWNER, "update job_clients set archived = false where name = 'Client 10'")).error).includes("client_limit"));
  await admin("update leave_org_plans set plan = 'paid', source = 'paid' where org_id = $1", [org]);
  ok("a paid business has no limit", !(await as(OWNER, client("Client 12"))).error);
  await admin("update leave_org_plans set plan = 'free', source = 'free' where org_id = $1", [org]);
  await admin("insert into leave_org_features (org_id, feature, enabled) values ($1, 'jobs_unlimited', true) on conflict (org_id, feature) do update set enabled = true", [org]);
  ok("an admin can switch unlimited clients on for a free business", !(await as(OWNER, client("Client 13"))).error);

  if (fail) process.exit(1);
  console.log("jobs db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
