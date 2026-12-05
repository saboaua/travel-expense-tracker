// Runs migration_leave_1 on a real Postgres engine (PGlite): who may do what, places on the schedule, invites, plans, audit, safe to run twice.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [OWNER, HR, MARIA, JON, STRANGER, ADMIN] = [id(1), id(2), id(3), id(4), id(5), id(6)];
const email = (u: string) => (u === OWNER ? "owner" : u === HR ? "ana" : u === MARIA ? "maria" : u === JON ? "jon" : u === ADMIN ? "admin" : "stranger") + "@example.com";
async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []): Promise<{ rows: T[]; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return { rows: (await db.query<T>(sql, params)).rows }; }
  catch (e) { return { rows: [], error: e instanceof Error ? e.message : String(e) }; }
  finally { await db.exec("reset role"); }
}
const admin = async (sql: string, params: unknown[] = []) => { await db.exec("reset role"); return (await db.query(sql, params)).rows as Record<string, unknown>[]; };
const num = async (sql: string, params: unknown[] = []) => Number((await admin(sql, params))[0].n);

async function main() {
  await db.exec(readFileSync("tests/sharing/stub.sql", "utf8"));
  for (const u of [OWNER, HR, MARIA, JON, STRANGER, ADMIN]) {
    await admin("insert into auth.users (id, email) values ($1, $2)", [u, email(u)]);
    await admin("insert into public.profiles (id, email, role) values ($1, $2, $3)", [u, email(u), u === ADMIN ? "admin" : "user"]);
  }
  await db.exec(readFileSync("supabase/migration_leave_1.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_leave_1.sql", "utf8")); // twice is fine

  // create a business: the creator is the owner, on a free plan, with default notification rules
  const org = (await as(OWNER, "select public.leave_create_org('Harbor Consulting', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  ok("a business is created", !!org);
  eq("the owner is joined and not on the schedule", (await as(OWNER, "select role, status, on_schedule from leave_members where org_id = $1", [org])).rows, [{ role: "owner", status: "joined", on_schedule: false }]);
  eq("a free plan starts", (await as(OWNER, "select plan, source from leave_org_plans where org_id = $1", [org])).rows, [{ plan: "free", source: "free" }]);
  eq("default notice rules exist", (await as(OWNER, "select count(*)::int as n from leave_notify_rules where org_id = $1", [org])).rows[0], { n: 8 });
  ok("a business needs a name", !!(await as(OWNER, "select public.leave_create_org('   ')")).error);
  for (let i = 0; i < 2; i++) await as(OWNER, "select public.leave_create_org($1)", [`Extra ${i}`]);
  ok("at most three businesses per person", !!(await as(OWNER, "select public.leave_create_org('Fourth')")).error);
  eq("a stranger sees no business", (await as(STRANGER, "select id from leave_orgs")).rows.length, 0);
  ok("nobody can insert a business directly", !!(await as(STRANGER, "insert into leave_orgs (owner_id, name) values ($1, 'x')", [STRANGER])).error);

  // adding people
  const add = (u: string, o: string, e: string, role: string, extra = "") => as<{ id: string }>(u, `select public.leave_add_member('${o}', '${e}', '${role}'${extra}) as id`);
  const hrAdd = await add(OWNER, org, "Ana@Example.com", "hr", ", true, true, false, true, null, current_date, 22, 0");
  ok("the owner adds HR", !hrAdd.error);
  eq("emails are stored in lower case", (await admin("select email from leave_members where role = 'hr'"))[0].email, "ana@example.com");
  eq("the allowance is a ledger line", (await admin("select kind, days::float as days from leave_ledger where member_id = $1", [hrAdd.rows[0].id])).length, 1);
  ok("a stranger cannot add people", !!(await add(STRANGER, org, "x@example.com", "employee")).error);
  ok("a plain employee-to-be cannot add people either", !!(await add(MARIA, org, "y@example.com", "employee")).error);
  ok("nobody can add an owner", !!(await add(OWNER, org, "o2@example.com", "owner")).error);
  ok("a bad email is refused", !!(await add(OWNER, org, "not-an-email", "employee")).error);
  ok("the same email twice is refused", !!(await add(OWNER, org, "ana@example.com", "employee")).error);

  // invites: claimed by the person with that email, once, for 14 days
  eq("an invite is waiting", (await admin("select status from leave_members where email = 'ana@example.com'"))[0].status, "invited");
  eq("claiming links the person", (await as(HR, "select public.leave_claim_invites() as n")).rows[0].n, 1);
  eq("claiming twice changes nothing", (await as(HR, "select public.leave_claim_invites() as n")).rows[0].n, 0);
  eq("HR is joined", (await admin("select status, user_id from leave_members where email = 'ana@example.com'"))[0], { status: "joined", user_id: HR });
  eq("a stranger claims nothing", (await as(STRANGER, "select public.leave_claim_invites() as n")).rows[0].n, 0);

  // HR can add employees but not HR; places are limited to 4 on the free plan
  ok("HR cannot add another HR", !!(await add(HR, org, "hr2@example.com", "hr")).error);
  const m1 = await add(HR, org, "maria@example.com", "employee", ", false, false, false, true, null, current_date, 20, 3");
  ok("HR adds an employee", !m1.error);
  { const r = await add(HR, org, "jon@example.com", "employee", ", false, false, true"); if (r.error) console.error("DEBUG second", r.error); ok("HR adds a second", !r.error); }
  ok("HR adds a View only person without using a place", !(await add(HR, org, "viewer@example.com", "view")).error);
  ok("the third place", !(await add(HR, org, "luis@example.com", "employee")).error);
  eq("places used: HR, two employees, one more", await num("select public.leave_places_used($1) as n", [org]), 4);
  eq("free limit is 4", await num("select public.leave_places_limit($1) as n", [org]), 4);
  eq("a fifth place is refused", (await add(HR, org, "fifth@example.com", "employee")).error?.includes("places_full"), true);
  ok("an off-schedule person does not need a place", !(await add(HR, org, "offsched@example.com", "employee", ", false, false, false, false")).error);
  ok("an expired invite frees its place", (await admin("update leave_members set invite_expires_at = now() - interval '1 day' where email = 'luis@example.com'"), true));
  eq("places used after an invite ran out", await num("select public.leave_places_used($1) as n", [org]), 3);
  ok("resending revives the invite", !(await as(HR, "select public.leave_resend_invite(id) from leave_members where email = 'luis@example.com'")).error);
  eq("and takes the place again", await num("select public.leave_places_used($1) as n", [org]), 4);

  // an admin raises the limit for this business only
  ok("a normal user cannot change a plan", !!(await as(OWNER, "update leave_org_plans set source = 'admin', seat_limit = 25 where org_id = $1", [org])).error || (await admin("select seat_limit from leave_org_plans where org_id = $1", [org]))[0].seat_limit === null);
  ok("an admin grants a plan", !(await as(ADMIN, "update leave_org_plans set plan = 'free', source = 'admin', seat_limit = 25 where org_id = $1", [org])).error);
  eq("the limit is now 25", await num("select public.leave_places_limit($1) as n", [org]), 25);
  ok("a fifth place now works", !(await add(HR, org, "fifth@example.com", "employee")).error);
  ok("an admin switches export on for this business", !(await as(ADMIN, "insert into leave_org_features (org_id, feature, enabled, source) values ($1, 'export', true, 'admin')", [org])).error);
  eq("members can read their business's features", (await as(MARIA, "select feature from leave_org_features where org_id = $1", [org])).rows.length, 0); // Maria has not joined yet
  await admin("update leave_members set user_id = $1, status = 'joined', joined_at = now() where email = 'maria@example.com'", [MARIA]);
  await admin("update leave_members set user_id = $1, status = 'joined', joined_at = now() where email = 'jon@example.com'", [JON]);
  eq("a joined member reads the features", (await as(MARIA, "select feature from leave_org_features where org_id = $1", [org])).rows.length, 1);
  ok("a member cannot change features", !!(await as(MARIA, "update leave_org_features set enabled = false where org_id = $1", [org])).error || (await admin("select enabled from leave_org_features where org_id = $1", [org]))[0].enabled === true);
  eq("a stranger reads nothing of it", (await as(STRANGER, "select feature from leave_org_features")).rows.length, 0);

  // self-approve and mixed modes are a plan feature
  eq("a free business cannot switch to self-approve", (await as(HR, "update leave_orgs set approval_mode = 'self' where id = $1", [org])).error?.includes("feature_off"), true);
  ok("approvers mode is always allowed", !(await as(HR, "update leave_orgs set approval_mode = 'approvers' where id = $1", [org])).error);
  ok("an admin switches the feature on for this business", !(await as(ADMIN, "insert into leave_org_features (org_id, feature, enabled, source) values ($1, 'self_approve', true, 'admin')", [org])).error);
  ok("then HR can choose mixed", !(await as(HR, "update leave_orgs set approval_mode = 'mixed' where id = $1", [org])).error);
  eq("the one question: export is on, audit is off", [(await admin("select public.leave_feature_on($1, 'export') as n", [org]))[0].n, (await admin("select public.leave_feature_on($1, 'audit_full') as n", [org]))[0].n], [true, false]);

  // what each role sees
  eq("an employee sees only themselves in the people list", (await as(MARIA, "select email from leave_members where org_id = $1", [org])).rows, [{ email: "maria@example.com" }]);
  eq("HR sees everyone", Number((await as(HR, "select count(*)::int as n from leave_members where org_id = $1", [org])).rows[0].n) >= 6, true);
  eq("an employee sees only their own ledger", (await as(MARIA, "select kind from leave_ledger where org_id = $1 order by kind", [org])).rows, [{ kind: "allowance" }, { kind: "carry" }]);
  eq("another employee sees none of Maria's", (await as(JON, "select id from leave_ledger where org_id = $1", [org])).rows.length, 0);
  ok("nobody writes the ledger directly", !!(await as(HR, "insert into leave_ledger (org_id, member_id, year, kind, days) values ($1, $2, 2026, 'adjust', 5)", [org, m1.rows[0].id])).error);

  // the people rules
  ok("HR cannot change the owner", !!(await as(HR, "select public.leave_update_member(id, 'employee') from leave_members where role = 'owner'")).error);
  ok("HR cannot remove the owner", !!(await as(HR, "select public.leave_remove_member(id) from leave_members where role = 'owner'")).error);
  ok("HR cannot change their own balance", !!(await as(HR, "select public.leave_update_member(id, null, null, null, null, null, null, false, 2026, 30, null) from leave_members where email = 'ana@example.com'")).error);
  ok("the owner can change HR's balance", !(await as(OWNER, "select public.leave_update_member(id, null, null, null, null, null, null, false, 2026, 30, null) from leave_members where email = 'ana@example.com'")).error);
  ok("HR changes an employee's days, and the ledger line changes", !(await as(HR, "select public.leave_update_member($1, null, null, null, null, null, null, false, 2026, 24, 2)", [m1.rows[0].id])).error);
  eq("one allowance line per year", (await admin("select kind, days::float as days from leave_ledger where member_id = $1 order by kind", [m1.rows[0].id])), [{ kind: "allowance", days: 24 }, { kind: "carry", days: 2 }]);
  ok("HR makes someone an approver", !(await as(HR, "select public.leave_update_member($1, 'approver', true)", [m1.rows[0].id])).error);
  ok("HR cannot promote to HR", !!(await as(HR, "select public.leave_update_member($1, 'hr')", [m1.rows[0].id])).error);
  ok("an employee cannot change anyone", !!(await as(JON, "select public.leave_update_member($1, 'view')", [m1.rows[0].id])).error);
  ok("a person can leave", !(await as(JON, "select public.leave_remove_member(id) from leave_members where email = 'jon@example.com'")).error);
  eq("history stays after leaving", (await admin("select status from leave_members where email = 'jon@example.com'"))[0].status, "removed");
  eq("the place is free again", await num("select public.leave_places_used($1) as n", [org]), 4);
  ok("a removed person can be invited again", !(await add(HR, org, "jon@example.com", "employee")).error);

  // holidays, closed days, notices: staff write, members read
  ok("HR adds a holiday", !(await as(HR, "insert into leave_holidays (org_id, holiday_date, name, source) values ($1, '2026-12-25', 'Christmas Day', 'manual')", [org])).error);
  ok("an employee cannot add one", !!(await as(MARIA, "insert into leave_holidays (org_id, holiday_date, name) values ($1, '2026-12-26', 'Boxing Day')", [org])).error);
  eq("an employee reads the holidays", (await as(MARIA, "select name from leave_holidays where org_id = $1", [org])).rows, [{ name: "Christmas Day" }]);
  eq("a stranger reads none", (await as(STRANGER, "select name from leave_holidays")).rows.length, 0);
  ok("HR adds a half closed day", !(await as(HR, "insert into leave_closed_days (org_id, closed_date, part, name) values ($1, '2026-12-24', 'pm', 'Christmas Eve')", [org])).error);
  ok("a bad part is refused", !!(await as(HR, "insert into leave_closed_days (org_id, closed_date, part, name) values ($1, '2026-12-31', 'evening', 'x')", [org])).error);
  ok("HR adds a notice recipient", !(await as(HR, "insert into leave_notify_rules (org_id, event, member_id) select $1, 'vacation_approved', id from leave_members where email = 'maria@example.com'", [org])).error);
  ok("a recipient from another business is refused", !!(await as(HR, "insert into leave_notify_rules (org_id, event, member_id) select $1, 'sick_reported', id from leave_members where email = 'maria@example.com'", [id(99)])).error);
  eq("an employee cannot read the notice rules", (await as(MARIA, "select id from leave_notify_rules")).rows.length, 0);

  // audit
  ok("changes are written to the audit log", (await num("select count(*)::int as n from leave_audit where org_id = $1", [org])) > 10);
  eq("HR reads the audit log", Number((await as(HR, "select count(*)::int as n from leave_audit where org_id = $1", [org])).rows[0].n) > 10, true);
  eq("an employee cannot", (await as(MARIA, "select id from leave_audit")).rows.length, 0);
  ok("nobody edits the audit log", !!(await as(OWNER, "delete from leave_audit")).error || (await num("select count(*)::int as n from leave_audit")) > 10);

  // the admin screen reads every business
  eq("an admin sees every business", (await as(ADMIN, "select id from leave_orgs")).rows.length, 3);
  eq("the free places can be changed by an admin only", [!!(await as(OWNER, "update leave_settings set free_places = 50")).error || (await num("select free_places as n from leave_settings")) === 4, !(await as(ADMIN, "update leave_settings set free_places = 5")).error], [true, true]);

  // deleting a person keeps the rest of the business
  await admin("delete from auth.users where id = $1", [MARIA]);
  eq("deleting an account keeps the business and the person's history row", (await admin("select count(*)::int as n from leave_members where email = 'maria@example.com'"))[0].n, 1);
  await admin("delete from auth.users where id = $1", [OWNER]);
  eq("deleting the owner's account removes the business and its data", await num("select count(*)::int as n from leave_orgs where id = $1", [org]), 0);
  eq("but the audit history stays", (await num("select count(*)::int as n from leave_audit where org_id = $1", [org])) > 10, true);

  console.log(fail ? `${fail} FAILED` : "leave-db: all checks passed");
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
