// First name, last name and company number for each person, and what the export lists (PGlite).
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
  await db.exec("alter table public.profiles add column if not exists last_name text");
  await db.exec("create table public.plan_payments (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), period text, amount numeric, status text default 'pending', kind text default 'pro', business_plan_id uuid, created_at timestamptz default now())");
  for (const f of ["1", "2", "3", "4", "5", "7", "8", "9", "10", "11", "11"]) await db.exec(readFileSync(`supabase/migration_leave_${f}.sql`, "utf8")); // the last one twice: safe to run again
  await admin("update leave_settings set free_places = 20 where id = 1");
  const org = (await as(OWNER, "select public.leave_create_org('Harbor', 'AW', 'UTC', false) as id")).rows[0].id as string;
  const add = async (email: string, role: string) => (await as<{ id: string }>(OWNER, "select public.leave_add_member($1, $2, $3, false, false, false, true, null, '2015-01-01'::date, 20, 0, 20) as id", [org, email, role])).rows[0].id;
  const hrId = await add("ana@example.com", "hr"); const mariaId = await add("maria@example.com", "employee"); const tomId = await add("tom@example.com", "employee");
  for (const u of [HR, MARIA]) await as(u, "select public.leave_claim_invites()");

  ok("HR sets a name and number", !(await as(HR, "select public.leave_set_person($1, '  Maria ', 'Lopez', 'E-1001')", [mariaId])).error);
  eq("trimmed and saved", (await admin("select first_name, last_name, company_number from leave_members where id = $1", [mariaId]))[0], { first_name: "Maria", last_name: "Lopez", company_number: "E-1001" });
  ok("the same number twice is refused", code(await as(OWNER, "select public.leave_set_person($1, 'Tom', 'Ruiz', 'e-1001')", [tomId]), "number_taken"));
  ok("a different number works", !(await as(OWNER, "select public.leave_set_person($1, 'Tom', 'Ruiz', 'E-1002')", [tomId])).error);
  ok("empty values clear the fields", !(await as(OWNER, "select public.leave_set_person($1, '', '', '')", [tomId])).error);
  eq("cleared", (await admin("select first_name, last_name, company_number from leave_members where id = $1", [tomId]))[0], { first_name: null, last_name: null, company_number: null });
  ok("an employee cannot change names", code(await as(MARIA, "select public.leave_set_person($1, 'X', 'Y', '1')", [tomId]), "not_allowed"));
  ok("a stranger cannot", code(await as(STRANGER, "select public.leave_set_person($1, 'X', 'Y', '1')", [mariaId]), "not_allowed"));
  ok("a too long name is refused", !!(await as(OWNER, "select public.leave_set_person($1, $2, 'Y', '1')", [tomId, "a".repeat(81)])).error);
  await as(OWNER, "update leave_orgs set hr_sections = array['import'] where id = $1", [org]);
  ok("without People or Staff, HR cannot", code(await as(HR, "select public.leave_set_person($1, 'A', 'B', '9')", [mariaId]), "not_allowed"));
  await as(OWNER, "update leave_orgs set hr_sections = array['staff'] where id = $1", [org]);
  ok("with only Staff, HR can", !(await as(HR, "select public.leave_set_person($1, 'Maria', 'Lopez', 'E-1001')", [mariaId])).error);
  await as(OWNER, "select public.leave_remove_member($1)", [tomId]);
  ok("a removed person gives their number back", !(await as(OWNER, "select public.leave_set_person($1, 'Ana', 'Cruz', 'E-1002')", [hrId])).error);

  await admin("insert into leave_org_features (org_id, feature, enabled, source) values ($1, 'export', true, 'admin')", [org]);
  const ex = await as<{ leave_export: { people: Record<string, unknown>[] } }>(OWNER, "select public.leave_export($1, 2026)", [org]);
  ok("export runs", !ex.error);
  if (!ex.error) {
    const p = ex.rows[0].leave_export.people;
    const maria = p.find((x) => x.email === "maria@example.com");
    eq("export name is first and last", maria?.name, "Maria Lopez");
    eq("export has the company number", maria?.company_number, "E-1001");
    ok("export has the start date, days and extra days", maria && "start_date" in maria && "days_per_year" in maria && "extra_days" in maria && "status" in maria && "first_name" in maria && "last_name" in maria);
  }

  // ---- the profile name comes first; what HR typed fills in only the gaps
  await admin("update profiles set first_name = 'Mariana', last_name = null where id = $1", [MARIA]);
  const names = async (u: string) => (await as<{ member_id: string; first_name: string | null; last_name: string | null }>(u, "select * from public.leave_member_names($1)", [org])).rows;
  eq("the owner sees the profile name", (await names(OWNER)).find((n) => n.member_id === mariaId), { member_id: mariaId, first_name: "Mariana", last_name: null });
  ok("people who have not joined have no profile name to show", !(await names(OWNER)).some((n) => n.member_id === tomId));
  eq("an employee sees only their own", (await names(MARIA)).map((n) => n.member_id), [mariaId]);
  eq("a stranger sees nothing", (await names(STRANGER)).length, 0);
  const ex2 = await as<{ leave_export: { people: Record<string, unknown>[] } }>(OWNER, "select public.leave_export($1, 2026)", [org]);
  const m2 = ex2.rows[0]?.leave_export.people.find((x) => x.email === "maria@example.com");
  eq("export: profile first name, HR fills the missing last name", [m2?.first_name, m2?.last_name, m2?.name], ["Mariana", "Lopez", "Mariana Lopez"]);
  await admin("update profiles set first_name = null where id = $1", [MARIA]);
  const ex3 = await as<{ leave_export: { people: Record<string, unknown>[] } }>(OWNER, "select public.leave_export($1, 2026)", [org]);
  eq("export: with no profile name, HR's name is used", ex3.rows[0]?.leave_export.people.find((x) => x.email === "maria@example.com")?.name, "Maria Lopez");

  // ---- company logo: only the owner, only a small picture
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
  ok("the owner sets a logo", !(await as(OWNER, "select public.leave_set_logo($1, $2)", [org, png])).error);
  eq("saved", (await admin("select logo from leave_orgs where id = $1", [org]))[0].logo, png);
  ok("HR cannot set it", code(await as(HR, "select public.leave_set_logo($1, $2)", [org, png]), "not_allowed"));
  ok("a stranger cannot", code(await as(STRANGER, "select public.leave_set_logo($1, $2)", [org, png]), "not_allowed"));
  ok("an SVG is refused", code(await as(OWNER, "select public.leave_set_logo($1, 'data:image/svg+xml;base64,PHN2Zz4=')", [org]), "bad_logo"));
  ok("a link is refused", code(await as(OWNER, "select public.leave_set_logo($1, 'https://x.test/a.png')", [org]), "bad_logo"));
  ok("an oversized picture is refused", code(await as(OWNER, "select public.leave_set_logo($1, $2)", [org, `data:image/png;base64,${"A".repeat(150001)}`]), "bad_logo"));
  ok("the owner removes it", !(await as(OWNER, "select public.leave_set_logo($1, null)", [org])).error);
  eq("removed", (await admin("select logo from leave_orgs where id = $1", [org]))[0].logo, null);
  ok("members can read the logo with the business", !(await as(MARIA, "select logo from leave_orgs where id = $1", [org])).error);
  if (fail) process.exit(1);
  console.log("leave person ok");
}
main();
