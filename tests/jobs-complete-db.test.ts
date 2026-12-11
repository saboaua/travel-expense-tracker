// Runs migration_jobs_4 (after jobs_1): finishing a job with the owner's form, required fields, photos that belong to the job, the report, who may read it. Safe to run twice.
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
  await db.exec(readFileSync("supabase/migration_jobs_1.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_4.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_4.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Construction', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  const add = (e: string, role: string) => as<{ id: string }>(OWNER, `select public.leave_add_member('${org}', '${e}', '${role}') as id`);
  const m: Record<string, string> = {};
  for (const [u, role] of [[HR, "hr"], [BOSS, "approver"], [MARIA, "employee"], [JON, "employee"]] as const) { m[u] = (await add(`${email(u)}@example.com`, role)).rows[0].id; await as(u, "select public.leave_claim_invites()"); }

  const cl = (await admin("insert into job_clients (org_id, name) values ($1, 'Maria Croes') returning id", [org]))[0].id as string;
  const mkJob = async (who: string | null, kind = "service") => (await admin("insert into jobs (org_id, client_id, kind, job_date, start_time, end_time, assigned_member_id) values ($1, $2, $3, '2026-12-14', '08:00', '09:00', $4) returning id", [org, cl, kind, who]))[0].id as string;
  const mariaJob = await mkJob(m[MARIA]);
  const jonJob = await mkJob(m[JON]);
  const loose = await mkJob(null);
  const fld = async (label: string, type: string, kind: string | null, required: boolean) => (await admin("insert into job_fields (org_id, kind, label, field_type, required) values ($1, $2, $3, $4, $5) returning id", [org, kind, label, type, required]))[0].id as string;
  const ph = await fld("pH", "number", "service", true);
  const note = await fld("Anything else?", "text", null, false);
  const photo = await fld("Photo", "photo", "service", false);
  await fld("Install only", "text", "install", true); // a field for another type never blocks this job

  const fin = (u: string, job: string, answers: unknown, notes = "ok") => as(u, `select public.jobs_finish('${job}', '${JSON.stringify(answers)}'::jsonb, '${notes}')`);
  ok("a required field must be answered", String((await fin(MARIA, mariaJob, {})).error).includes("field_required"));
  ok("an empty answer does not count", String((await fin(MARIA, mariaJob, { [ph]: { l: "pH", t: "number", v: "" } })).error).includes("field_required"));
  ok("a null answer does not count", String((await fin(MARIA, mariaJob, { [ph]: { l: "pH", t: "number", v: null } })).error).includes("field_required"));
  const mine = (n: string) => `${org}/${mariaJob}/${n}.jpg`;
  ok("a photo of another job is refused", String((await fin(MARIA, mariaJob, { [ph]: { l: "pH", t: "number", v: 7.4 }, [photo]: { l: "Photo", t: "photo", v: [`${org}/${jonJob}/a.jpg`] } })).error).includes("bad_answers"));
  ok("a photo path of another business is refused", String((await fin(MARIA, mariaJob, { [ph]: { l: "pH", t: "number", v: 7.4 }, [photo]: { l: "Photo", t: "photo", v: [`${id(99)}/${mariaJob}/a.jpg`] } })).error).includes("bad_answers"));
  ok("a photo that is not text is refused", String((await fin(MARIA, mariaJob, { [ph]: { l: "pH", t: "number", v: 7.4 }, [photo]: { l: "Photo", t: "photo", v: [5] } })).error).includes("bad_answers"));
  ok("answers must be an object", String((await as(MARIA, `select public.jobs_finish('${mariaJob}', '[1]'::jsonb, 'x')`)).error).includes("bad_answers"));
  ok("comments are limited", String((await as(MARIA, `select public.jobs_finish('${mariaJob}', '{}'::jsonb, '${"x".repeat(2001)}')`)).error).includes("bad_answers"));
  ok("answers of 0 count as answered", !(await fin(MARIA, mariaJob, { [ph]: { l: "pH", t: "number", v: 0 } })).error);
  eq("it is done", (await admin("select status from jobs where id = $1", [mariaJob]))[0], { status: "done" });
  ok("the full form with photos and comments is saved", !(await fin(MARIA, mariaJob, { [ph]: { l: "pH", t: "number", v: 7.4 }, [note]: { l: "Anything else?", t: "text", v: "Pump is noisy" }, [photo]: { l: "Photo", t: "photo", v: [mine("a"), mine("b")] } }, "Cleaned the filter")).error);
  const rep = (await as<{ r: { status: string; notes: string; answers: Record<string, { v: unknown }> } }>(MARIA, `select public.jobs_report('${mariaJob}') as r`)).rows[0].r;
  eq("the report gives back what was filled in", [rep.status, rep.notes, rep.answers[ph].v, rep.answers[photo].v], ["done", "Cleaned the filter", 7.4, [mine("a"), mine("b")]]);
  eq("a manager reads the report", ((await as<{ r: { notes: string } }>(HR, `select public.jobs_report('${mariaJob}') as r`)).rows[0].r).notes, "Cleaned the filter");
  ok("another employee cannot read it", !!(await as(JON, `select public.jobs_report('${mariaJob}')`)).error);
  ok("a stranger cannot read it", !!(await as(STRANGER, `select public.jobs_report('${mariaJob}')`)).error);
  ok("another employee cannot finish it", !!(await fin(JON, mariaJob, { [ph]: { l: "pH", t: "number", v: 1 } })).error);
  ok("nobody but a manager finishes an unassigned job", !!(await fin(MARIA, loose, { [ph]: { l: "pH", t: "number", v: 1 } })).error && !(await fin(BOSS, loose, { [ph]: { l: "pH", t: "number", v: 1 } })).error);
  await admin("update jobs set status = 'cancelled' where id = $1", [jonJob]);
  ok("a cancelled job cannot be finished", String((await fin(JON, jonJob, { [ph]: { l: "pH", t: "number", v: 1 } })).error).includes("job_cancelled"));

  // who may touch a photo file
  const okName = async (u: string, name: string) => (await as<{ o: boolean }>(u, `select public.jobs_photo_ok('${name}') as o`)).rows[0].o;
  eq("the assigned person may use their job's photos", await okName(MARIA, mine("x")), true);
  eq("a manager may", await okName(OWNER, mine("x")), true);
  eq("another employee may not", await okName(JON, mine("x")), false);
  eq("a stranger may not", await okName(STRANGER, mine("x")), false);
  eq("a path of another business with this job id may not", await okName(MARIA, `${id(99)}/${mariaJob}/x.jpg`), false);
  eq("a path that is not a job may not", [await okName(MARIA, "x"), await okName(MARIA, "../../x"), await okName(MARIA, `${org}/${id(98)}/x.jpg`)], [false, false, false]);

  // the form itself: who edits it
  ok("an employee cannot change the form", !!(await as(MARIA, `insert into job_fields (org_id, label) values ('${org}', 'x')`)).error);
  eq("an employee cannot remove a field", (await as(MARIA, "delete from job_fields returning id")).rows.length, 0);
  eq("a manager removes a field", (await as(BOSS, `delete from job_fields where id = '${note}' returning id`)).rows.length, 1);

  if (fail) process.exit(1);
  console.log("jobs complete db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
