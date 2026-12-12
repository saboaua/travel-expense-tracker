// Runs migration_jobs_7 (service reports). Original: migration_jobs_4 (after jobs_1): finishing a job with the owner's form, required fields, photos that belong to the job, the report, who may read it. Safe to run twice.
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
  for (const f of ["migration_schedule_1", "migration_jobs_1", "migration_jobs_2", "migration_jobs_3", "migration_jobs_4", "migration_jobs_5", "migration_jobs_7", "migration_jobs_8", "migration_jobs_9", "migration_jobs_10"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_10.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Pools', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  await admin("update public.leave_orgs set trade = 'pool', logo = 'data:image/png;base64,AAAA', contact_phone = '297 555 1234' where id = $1", [org]);
  const mem = async (uid: string, who: string) => { await admin("insert into public.leave_members (org_id, user_id, email, role, status, joined_at) values ($1, $2, $3, 'employee', 'joined', now())", [org, uid, `${who}@example.com`]); return (await admin("select id from public.leave_members where org_id = $1 and user_id = $2", [org, uid]))[0].id as string; };
  const maria = await mem(MARIA, "maria"); await mem(JON, "jon");
  const client = (await admin("insert into public.job_clients (org_id, name, email, phone) values ($1, 'Ana Lopez', 'ana@example.com', '297 555 0000') returning id", [org]))[0].id as string;
  const field = (await admin("insert into public.job_fields (org_id, label, field_type, sort) values ($1, 'Free chlorine (ppm)', 'number', 1) returning id", [org]))[0].id as string;
  const mk = async (status: string) => (await admin("insert into public.jobs (org_id, client_id, kind, job_date, start_time, end_time, assigned_member_id, status, answers, work_notes) values ($1, $2, 'service', current_date, '09:00', '10:00', $3, $4, $5::jsonb, 'All good') returning id", [org, client, maria, status, JSON.stringify({ [field]: { l: "Free chlorine (ppm)", t: "number", v: 2.5 }, zzz: { l: "Old question", t: "text", v: "kept" } })]))[0].id as string;
  const done = await mk("done"), open = await mk("scheduled");
  const link = (uid: string, job: string) => as<{ jobs_report_link: { token: string; client_email: string } }>(uid, "select public.jobs_report_link($1)", [job]);

  ok("without Business Pro there is no report link", /plan_feature/.test((await link(OWNER, done)).error ?? ""));
  await admin("insert into public.leave_org_features (org_id, feature, enabled) values ($1, 'reports', true)", [org]);
  const l1 = await link(OWNER, done);
  ok("the owner gets the private link", !l1.error && /^[0-9a-f]{32}$/.test(l1.rows[0]?.jobs_report_link?.token ?? ""));
  const token = l1.rows[0].jobs_report_link.token;
  eq("it carries who to send it to", l1.rows[0].jobs_report_link.client_email, "ana@example.com");
  eq("the same job gives the same link", (await link(OWNER, done)).rows[0].jobs_report_link.token, token);
  ok("the person on the job can get it", !(await link(MARIA, done)).error);
  ok("someone else on the team cannot", !!(await link(JON, done)).error);
  ok("a stranger cannot", !!(await link(STRANGER, done)).error);
  ok("a job that is not finished has no report", /job_not_done/.test((await link(OWNER, open)).error ?? ""));

  const pub = (await admin("select public.report_public($1) as r", [token]))[0].r as { business: { name: string; has_logo: boolean }; client: string; who: string; notes: string; answers: { l: string }[] };
  eq("the page shows the business, the first name, who did it and the notes", [pub.business.name, pub.business.has_logo, pub.client, pub.who, pub.notes], ["Harbor Pools", true, "Ana", "Maria", "All good"]);
  eq("answers come in the order of the form, old questions last", pub.answers.map((a) => a.l), ["Free chlorine (ppm)", "Old question"]);
  eq("no phone or email of the client leaks into the page", JSON.stringify(pub).includes("ana@example.com") || JSON.stringify(pub).includes("555 0000"), false);
  eq("the logo is available for the email", (await admin("select public.report_logo($1) as l", [token]))[0].l, "data:image/png;base64,AAAA");
  eq("a wrong code gives nothing", (await admin("select public.report_public($1) as r", ["0".repeat(32)]))[0].r, null);
  eq("a short code gives nothing", (await admin("select public.report_public($1) as r", ["abc"]))[0].r, null);
  await admin("update public.jobs set status = 'cancelled' where id = $1", [done]);
  eq("a job that is no longer finished shows nothing", (await admin("select public.report_public($1) as r", [token]))[0].r, null);
  await admin("update public.jobs set status = 'done' where id = $1", [done]);
  await admin("update public.leave_org_features set enabled = false where org_id = $1 and feature = 'reports'", [org]);
  eq("when the plan ends the page stops", [(await admin("select public.report_public($1) as r", [token]))[0].r, (await admin("select public.report_logo($1) as r", [token]))[0].r], [null, null]);
  await admin("update public.leave_org_features set enabled = true where org_id = $1 and feature = 'reports'", [org]);

  ok("the browser cannot read the public page directly", !!(await as(OWNER, "select public.report_public($1)", [token])).error);
  ok("signed-out cannot either", await db.exec("reset role; set role anon;").then(() => db.query("select public.report_public($1)", [token])).then(() => false, () => true));
  await db.exec("reset role");

  ok("the owner saves the settings", !(await as(OWNER, "select public.jobs_report_settings($1, true, '  Thank you!  ')", [org])).error);
  eq("saved", (await admin("select report_auto_email, report_note from public.leave_orgs where id = $1", [org]))[0], { report_auto_email: true, report_note: "Thank you!" });
  ok("staff cannot change them", !!(await as(MARIA, "select public.jobs_report_settings($1, false, null)", [org])).error);
  ok("a long note is refused", !!(await as(OWNER, "select public.jobs_report_settings($1, true, $2)", [org, "x".repeat(301)])).error);

  if (fail) process.exit(1);
  console.log("jobs report db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
