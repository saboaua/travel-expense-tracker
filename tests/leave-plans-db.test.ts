// Business Pro plans on a real Postgres engine (PGlite): free is one business, a paid owner plan raises it, and an ended plan makes the extras read only.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [OWNER, OTHER, ADMIN] = [id(1), id(2), id(3)];
async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []): Promise<{ rows: T[]; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return { rows: (await db.query<T>(sql, params)).rows }; }
  catch (e) { return { rows: [], error: e instanceof Error ? e.message : String(e) }; }
  finally { await db.exec("reset role"); }
}
const admin = async (sql: string, params: unknown[] = []) => { await db.exec("reset role"); return (await db.query(sql, params)).rows as Record<string, unknown>[]; };

async function main() {
  await db.exec(readFileSync("tests/sharing/stub.sql", "utf8"));
  for (const u of [OWNER, OTHER, ADMIN]) {
    await admin("insert into auth.users (id, email) values ($1, $2)", [u, `${u.slice(-1)}@example.com`]);
    await admin("insert into public.profiles (id, email, role) values ($1, $2, $3)", [u, `${u.slice(-1)}@example.com`, u === ADMIN ? "admin" : "user"]);
  }
  // the Pro payments table exists before the leave migration touches it
  await db.exec(`create table public.plan_payments (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), period text not null default 'monthly', amount numeric not null default 0, status text not null default 'pending');
    alter table public.plan_payments enable row level security;`);
  for (const f of ["1", "2", "3", "4", "5", "5"]) await db.exec(readFileSync(`supabase/migration_leave_${f}.sql`, "utf8")); // the last one twice: safe to run again
  await admin("update public.leave_settings set free_places = 2");

  // free: exactly one business
  const a = await as<{ leave_create_org: string }>(OWNER, "select public.leave_create_org('First') as leave_create_org");
  ok("the first business is created", !a.error);
  const second = await as(OWNER, "select public.leave_create_org('Second')");
  ok("a second business on the free plan is refused", /too_many/.test(second.error ?? ""));
  eq("the free cap is one", (await as<{ n: number }>(OWNER, "select public.leave_owner_cap(auth.uid()) as n")).rows[0].n, 1);
  const org1 = (a.rows[0] as unknown as { leave_create_org: string }).leave_create_org;

  // people cannot buy for themselves: no direct writes to plans, and a payment cannot be marked as a business payment
  ok("an owner cannot insert a plan", !!(await as(OWNER, "insert into public.leave_business_plans (name, businesses) values ('x', 2)")).error);
  ok("an owner cannot grant themselves a plan", !!(await as(OWNER, "insert into public.leave_owner_plans (user_id, businesses, plan_name) values (auth.uid(), 5, 'x')")).error);
  ok("an owner cannot file a business payment directly", !!(await as(OWNER, "insert into public.plan_payments (user_id, kind) values (auth.uid(), 'business')")).error);

  // admin creates plans; only active ones show to people
  const [p1] = await admin("insert into public.leave_business_plans (name, businesses, seats, monthly_price, yearly_price) values ('Team', 3, 15, 25, 250) returning id");
  await admin("insert into public.leave_business_plans (name, businesses, active) values ('Hidden', 9, false)");
  const seen = await as<{ name: string }>(OWNER, "select name from public.leave_business_plans order by name");
  eq("people see active plans only", seen.rows.map((r) => r.name), ["Team"]);
  eq("an admin sees all plans", (await as(ADMIN, "select 1 from public.leave_business_plans")).rows.length, 2);

  // free business has the free places; no export
  eq("free places", (await as<{ n: number }>(OWNER, "select public.leave_places_limit($1) as n", [org1])).rows[0].n, 2);
  eq("no export on free", (await as<{ b: boolean }>(OWNER, "select public.leave_feature_on($1, 'export') as b", [org1])).rows[0].b, false);

  // paid: the plan is confirmed (service side) and the owner can have three businesses, 15 places each, with the features
  await admin("insert into public.leave_owner_plans (user_id, plan_id, plan_name, businesses, seats, period, ends_on) values ($1, $2, 'Team', 3, 15, 'yearly', current_date + 30)", [OWNER, p1.id]);
  eq("the cap follows the plan", (await as<{ n: number }>(OWNER, "select public.leave_owner_cap(auth.uid()) as n")).rows[0].n, 3);
  ok("a second business is allowed", !(await as(OWNER, "select public.leave_create_org('Second')")).error);
  ok("a third business is allowed", !(await as(OWNER, "select public.leave_create_org('Third')")).error);
  ok("a fourth is refused", /too_many/.test((await as(OWNER, "select public.leave_create_org('Fourth')")).error ?? ""));
  eq("places follow the plan", (await as<{ n: number }>(OWNER, "select public.leave_places_limit($1) as n", [org1])).rows[0].n, 15);
  eq("features follow the plan", (await as<{ b: boolean }>(OWNER, "select public.leave_feature_on($1, 'export') as b", [org1])).rows[0].b, true);
  eq("someone else's businesses are not affected", (await as<{ n: number }>(OTHER, "select public.leave_owner_cap(auth.uid()) as n")).rows[0].n, 1);
  const mine = (await as<{ j: { cap: number; owned: number; running: boolean; plan_name: string; locked: string[] } }>(OWNER, "select public.leave_my_plan() as j")).rows[0].j;
  eq("my plan: cap, owned, running, name, nothing locked", [mine.cap, mine.owned, mine.running, mine.plan_name, mine.locked.length], [3, 3, true, "Team", 0]);
  ok("people can still be added while the plan runs", !(await as(OWNER, "select public.leave_add_member($1, 'new@example.com', 'employee')", [org1])).error);

  // the plan ends: the oldest business stays usable, the extra two are read only
  await admin("update public.leave_owner_plans set ends_on = current_date - 1 where user_id = $1", [OWNER]);
  eq("the cap is one again", (await as<{ n: number }>(OWNER, "select public.leave_owner_cap(auth.uid()) as n")).rows[0].n, 1);
  const ended = (await as<{ j: { running: boolean; locked: string[]; ends_on: string } }>(OWNER, "select public.leave_my_plan() as j")).rows[0].j;
  eq("two businesses are locked", [ended.running, ended.locked.length], [false, 2]);
  ok("the first business is not locked", !ended.locked.includes(org1));
  eq("the first business is back on free places", (await as<{ n: number }>(OWNER, "select public.leave_places_limit($1) as n", [org1])).rows[0].n, 2);
  eq("and loses the paid features", (await as<{ b: boolean }>(OWNER, "select public.leave_feature_on($1, 'export') as b", [org1])).rows[0].b, false);
  ok("the first business still takes people", !(await as(OWNER, "select public.leave_add_member($1, 'again@example.com', 'view')", [org1])).error);
  const extra = ended.locked[0];
  ok("a locked business refuses a new person", /plan_ended/.test((await as(OWNER, "select public.leave_add_member($1, 'late@example.com', 'view')", [extra])).error ?? ""));
  const member = (await admin("select id from public.leave_members where org_id = $1 and role = 'owner'", [extra]))[0].id;
  ok("a locked business refuses a change", /plan_ended/.test((await as(OWNER, "select public.leave_update_member($1, p_can_export => true)", [member])).error ?? ""));
  ok("a locked business can still be read", (await as(OWNER, "select 1 from public.leave_orgs where id = $1", [extra])).rows.length === 1);
  ok("a new business is refused", /too_many/.test((await as(OWNER, "select public.leave_create_org('Another')")).error ?? ""));

  // renewing unlocks them again
  await admin("update public.leave_owner_plans set ends_on = current_date + 30 where user_id = $1", [OWNER]);
  eq("renewed: nothing is locked", (await as<{ j: { locked: string[] } }>(OWNER, "select public.leave_my_plan() as j")).rows[0].j.locked.length, 0);
  ok("renewed: the extra business takes people", !(await as(OWNER, "select public.leave_add_member($1, 'late@example.com', 'view')", [extra])).error);

  if (fail) { console.error(`${fail} failed`); process.exit(1); }
  console.log("leave plans db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
