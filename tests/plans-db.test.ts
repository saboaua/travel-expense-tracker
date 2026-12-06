// Free, Pro and Business on a real Postgres engine (PGlite): Business includes Pro, a spouse gets Pro, and the split keeps current Pro people.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [FREE, PRO, BIZ, SPOUSE, SECOND, ADMIN, NEWPRO] = [1, 2, 3, 4, 5, 6, 7].map(id);
async function as<T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []): Promise<{ rows: T[]; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role authenticated;`);
  try { return { rows: (await db.query<T>(sql, params)).rows }; }
  catch (e) { return { rows: [], error: e instanceof Error ? e.message : String(e) }; }
  finally { await db.exec("reset role"); }
}
const server = async (sql: string, params: unknown[] = []) => { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role;"); try { return (await db.query(sql, params)).rows as Record<string, unknown>[]; } finally { await db.exec("reset role"); } };
const admin = async (sql: string, params: unknown[] = []) => { await db.exec("reset role"); return (await db.query(sql, params)).rows as Record<string, unknown>[]; };
const extras = async (uid: string) => (await server("select public.plan_extras($1) as e", [uid]))[0].e as { business: boolean; grandfathered: boolean; spouse_pro: boolean };

async function main() {
  await db.exec(readFileSync("tests/sharing/stub.sql", "utf8"));
  for (const u of [FREE, PRO, BIZ, SPOUSE, SECOND, ADMIN, NEWPRO]) {
    await admin("insert into auth.users (id, email) values ($1, $2)", [u, `${u.slice(-1)}@example.com`]);
    await admin("insert into public.profiles (id, email, role) values ($1, $2, $3)", [u, `${u.slice(-1)}@example.com`, u === ADMIN ? "admin" : "user"]);
  }
  await db.exec(`create table public.plan_payments (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), period text not null default 'monthly', amount numeric not null default 0, currency text not null default 'USD', method text not null default 'other', reference text, status text not null default 'pending', created_at timestamptz not null default now());
    alter table public.plan_payments enable row level security;`);
  for (const f of ["1", "2", "3", "4", "5"]) await db.exec(readFileSync(`supabase/migration_leave_${f}.sql`, "utf8"));
  await db.exec(`create table public.user_plans (user_id uuid primary key references auth.users(id) on delete cascade, plan text not null default 'pro', period text, ends_on date);
    create table public.pro_limits (id int primary key default 1, starts_household date, updated_at timestamptz not null default now());
    insert into public.pro_limits (id) values (1);
    create table public.households (id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id));
    create table public.household_members (household_id uuid not null references public.households(id) on delete cascade, user_id uuid not null, role text not null default 'member', joined_at timestamptz not null default now(), primary key (household_id, user_id));`);
  for (let i = 0; i < 2; i++) await db.exec(readFileSync("supabase/migration_plans_1.sql", "utf8")); // twice: safe to run again

  // nothing yet: everyone is plain Free
  eq("a free person has nothing extra", await extras(FREE), { business: false, spouse_pro: false, grandfathered: false });

  // a paid Business plan makes the owner a Business person
  const [plan] = await admin("insert into public.leave_business_plans (name, businesses, seats, monthly_price, yearly_price) values ('Team', 3, 15, 25, 250) returning id");
  await admin("insert into public.leave_owner_plans (user_id, plan_id, plan_name, businesses, seats, period, ends_on) values ($1, $2, 'Team', 3, 15, 'yearly', current_date + 30)", [BIZ, plan.id]);
  eq("a Business owner is Business", (await extras(BIZ)).business, true);
  await admin("update public.leave_owner_plans set ends_on = current_date - 1 where user_id = $1", [BIZ]);
  eq("an ended Business plan is not Business", (await extras(BIZ)).business, false);
  await admin("update public.leave_owner_plans set ends_on = current_date + 30 where user_id = $1", [BIZ]);

  // a signed-in person can only ask about themselves; the server can ask about anyone
  eq("a person sees their own", ((await as<{ e: { business: boolean } }>(BIZ, "select public.plan_extras($1) as e", [BIZ])).rows[0].e).business, true);
  eq("a person cannot look at someone else", (await as<{ e: unknown }>(FREE, "select public.plan_extras($1) as e", [BIZ])).rows[0].e, null);
  ok("the anonymous role cannot call it", await (async () => { await db.exec("reset role; set role anon"); try { await db.query("select public.plan_extras($1)", [BIZ]); return false; } catch { return true; } finally { await db.exec("reset role"); } })());

  // spouse: the first other person in a Pro person's household gets Pro; the second does not
  await admin("insert into public.user_plans (user_id, plan, period, ends_on) values ($1, 'pro', 'yearly', current_date + 60)", [PRO]);
  const [h] = await admin("insert into public.households (owner_id) values ($1) returning id", [PRO]);
  await admin("insert into public.household_members (household_id, user_id, role, joined_at) values ($1, $2, 'owner', now() - interval '2 days'), ($1, $3, 'member', now() - interval '1 day'), ($1, $4, 'member', now())", [h.id, PRO, SPOUSE, SECOND]);
  eq("the spouse gets Pro", (await extras(SPOUSE)).spouse_pro, true);
  eq("a second member does not", (await extras(SECOND)).spouse_pro, false);
  eq("the owner is not their own spouse", (await extras(PRO)).spouse_pro, false);
  await admin("update public.user_plans set ends_on = current_date - 1 where user_id = $1", [PRO]);
  eq("the spouse loses Pro when the owner's Pro ends", (await extras(SPOUSE)).spouse_pro, false);
  await admin("update public.user_plans set ends_on = current_date + 60 where user_id = $1", [PRO]);
  // a Business owner's household works the same way
  const [h2] = await admin("insert into public.households (owner_id) values ($1) returning id", [BIZ]);
  await admin("insert into public.household_members (household_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')", [h2.id, BIZ, FREE]);
  eq("a Business owner's spouse gets Pro", (await extras(FREE)).spouse_pro, true);
  await admin("delete from public.household_members where user_id = $1 and role = 'member' and household_id = $2", [FREE, h2.id]);

  // the household works for a Business owner who has no Pro of their own
  eq("the household gate opens for a Business owner", (await server("select public.hh_gate_ok($1) as b", [BIZ]))[0].b, true);
  eq("and stays shut for a free person once the household limit starts", (await (async () => { await admin("update public.pro_limits set starts_household = current_date - 1"); return (await server("select public.hh_gate_ok($1) as b", [FREE]))[0].b; })()), false);

  // the split: only the server can start it
  ok("a person cannot start the split", !!(await as(PRO, "select public.plan_set_split(current_date + 10, 'plan_ends', null)")).error);
  ok("an admin session is not enough either: it goes through the server", !!(await as(ADMIN, "select public.plan_set_split(current_date + 10, 'plan_ends', null)")).error);
  eq("starting the split counts the people who keep their features", Number((await server("select public.plan_set_split(current_date + 10, 'plan_ends', null) as n"))[0].n), 1);
  eq("a current Pro person keeps business features", (await extras(PRO)).grandfathered, true);
  await admin("insert into public.user_plans (user_id, plan, period, ends_on) values ($1, 'pro', 'monthly', current_date + 30)", [NEWPRO]);
  eq("someone who buys Pro after that does not", (await extras(NEWPRO)).grandfathered, false);
  await admin("update public.user_plans set ends_on = current_date - 1 where user_id = $1", [PRO]);
  eq("it ends with their Pro plan", (await extras(PRO)).grandfathered, false);
  await admin("update public.user_plans set ends_on = current_date + 60 where user_id = $1", [PRO]);
  eq("a renewal does not move the end: they kept it only for the plan they had", (await admin("select until::text as u from public.plan_grandfathered where user_id = $1", [PRO]))[0].u, (await admin("select (current_date + 60)::text as u"))[0].u);

  // fixed day
  let bad = ""; try { await server("select public.plan_set_split(current_date + 10, 'fixed_date', current_date)"); } catch (e) { bad = String(e); }
  ok("a fixed day before the start is refused", /bad_until/.test(bad));
  bad = ""; try { await server("select public.plan_set_split(current_date + 10, 'fixed_date', null)"); } catch (e) { bad = String(e); }
  ok("a fixed day needs a day", /bad_until/.test(bad));
  bad = ""; try { await server("select public.plan_set_split(current_date + 10, 'sometime', null)"); } catch (e) { bad = String(e); }
  ok("an unknown option is refused", /bad_mode/.test(bad));
  await server("select public.plan_set_split(current_date + 10, 'fixed_date', current_date + 100)");
  eq("a fixed day keeps current Pro people until that day", (await admin("select until::text as u from public.plan_grandfathered where user_id = $1", [PRO]))[0].u, (await admin("select (current_date + 100)::text as u"))[0].u);
  eq("the settings are saved", (await admin("select grandfather_mode as m, split_from::text as f from public.pro_limits where id = 1"))[0].m, "fixed_date");

  // clearing the split puts everything back
  await server("select public.plan_set_split(null, 'plan_ends', null)");
  eq("clearing removes the list", (await admin("select count(*)::int as n from public.plan_grandfathered"))[0].n, 0);
  eq("and the day", (await admin("select split_from from public.pro_limits where id = 1"))[0].split_from, null);

  if (fail) { console.error(`${fail} failed`); process.exit(1); }
  console.log("plans db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
