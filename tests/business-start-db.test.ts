// Runs migration_business_1 (start a business in one step). Original: migration_jobs_4 (after jobs_1): finishing a job with the owner's form, required fields, photos that belong to the job, the report, who may read it. Safe to run twice.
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
  for (const f of ["migration_schedule_1", "migration_jobs_1", "migration_jobs_2", "migration_jobs_3", "migration_jobs_4", "migration_jobs_5", "migration_business_1"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_business_1.sql", "utf8")); // twice is fine

  const start = (uid: string, args: unknown[]) => as<{ id: string }>(uid, "select public.leave_start_business($1, $2, $3, $4, $5, $6, $7, $8) as id", args);
  const orgRow = async (o: string) => (await admin("select trade, contact_phone, contact_email, contact_address, currency, name from public.leave_orgs where id = $1", [o]))[0];

  const pool = await start(OWNER, ["  Blue   Water Pools ", "AW", true, "pool", " 297 555 1234 ", "hello@bluewater.example", "Palm Beach 12", "usd"]);
  ok("a business starts in one call", !pool.error && !!pool.rows[0]?.id);
  const o1 = pool.rows[0].id;
  eq("the name, kind of work and details are saved together", await orgRow(o1), { trade: "pool", contact_phone: "297 555 1234", contact_email: "hello@bluewater.example", contact_address: "Palm Beach 12", currency: "USD", name: "Blue   Water Pools" });
  eq("the owner is a member on the schedule", (await admin("select role, on_schedule, status from public.leave_members where org_id = $1", [o1]))[0], { role: "owner", on_schedule: true, status: "joined" });
  ok("the owner can use Jobs at once", (await as(OWNER, "select public.jobs_can_edit($1) as ok", [o1])).rows[0]?.ok === true);

  const plain = await start(OWNER, ["Harbor Consulting", "AW", false, null, null, null, null, "AWG"]).then((r) => r);
  ok("a second business needs the plan (free plan has one)", !!plain.error);
  await admin("update public.leave_orgs set trade = trade where id = $1", [o1]);

  // A different person: leave-and-schedule only, no kind of work
  const solo = await start(JON, ["Jon Services", "AW", true, null, "", "", "", ""]);
  ok("leave and schedule only: no kind of work", !solo.error && (await orgRow(solo.rows[0].id)).trade === null);
  eq("empty details stay empty and currency falls back to AWG", [(await orgRow(solo.rows[0].id)).contact_phone, (await orgRow(solo.rows[0].id)).currency], [null, "AWG"]);

  ok("an unknown kind of work is refused", !!(await start(MARIA, ["Maria Co", "AW", true, "rocketry", null, null, null, "AWG"])).error);
  ok("a wrong email is refused", !!(await start(MARIA, ["Maria Co", "AW", true, "pool", null, "not-an-email", null, "AWG"])).error);
  ok("a missing name is refused", !!(await start(MARIA, ["   ", "AW", true, "pool", null, null, null, "AWG"])).error);
  eq("a refused start leaves nothing behind", (await admin("select count(*)::int as n from public.leave_orgs where owner_id = $1", [MARIA]))[0].n, 0);

  const anon = await db.exec("reset role; set role anon;").then(() => db.query("select public.leave_start_business('X')")).then(() => null, (e) => String(e));
  await db.exec("reset role");
  ok("a signed-out person cannot start one", !!anon);

  if (fail) process.exit(1);
  console.log("business start db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
