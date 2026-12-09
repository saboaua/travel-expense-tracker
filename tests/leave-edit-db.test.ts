// Changing a waiting request and taking back an approved one, on the real migrations (PGlite): the same rules as asking, who may, link people, history.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [OWNER, HR, MARIA, JON, APPR, STRANGER] = [id(1), id(2), id(3), id(4), id(5), id(6)];
const NAMES: Record<string, string> = { [OWNER]: "owner", [HR]: "ana", [MARIA]: "maria", [JON]: "jon", [APPR]: "pia", [STRANGER]: "stranger" };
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
  for (let n = 1; n <= 22; n++) await db.exec(readFileSync(`supabase/migration_leave_${n}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_leave_22.sql", "utf8")); // twice is fine
  await admin("update leave_settings set free_places = 20 where id = 1");

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Consulting', 'AW', 'UTC', false) as id")).rows[0].id as string;
  const std = ", false, false, false, true, null, current_date, 20, 0, 20";
  const add = async (email: string, role: string, extra = std, access = "account") => (await as<{ id: string }>(OWNER, `select public.leave_add_member('${org}', '${email}', '${role}'${extra}, '${access}') as id`)).rows[0]?.id as string;
  const apprId = await add("pia@example.com", "approver", ", true, false, false, true, null, current_date, 20, 0, 20");
  const mariaId = await add("maria@example.com", "employee", `, false, false, false, true, '${apprId}', current_date, 20, 0, 20`);
  const jonId = await add("jon@example.com", "employee");
  await add("ana@example.com", "hr");
  const linkId = await add("lena@example.com", "employee", std, "link");
  for (const u of [APPR, MARIA, JON, HR]) await as(u, "select public.leave_claim_invites()");
  await as(OWNER, "insert into leave_holidays (org_id, holiday_date, name) values ($1, '2035-03-07', 'Holiday')", [org]);
  await as(HR, "insert into leave_closed_days (org_id, closed_date, part, name) values ($1, '2035-03-09', 'full', 'Company day')", [org]);

  const submit = (u: string, a: string, fp: string, b: string, tp: string) => as<{ id: string }>(u, "select public.leave_submit_request($1, $2, $3, $4, $5, null, null) as id", [org, a, fp, b, tp]);
  const edit = (u: string, req: string, a: string, fp: string, b: string, tp: string, note: string | null = null) => as(u, "select public.leave_edit_request($1, $2, $3, $4, $5, $6)", [req, a, fp, b, tp, note]);
  const row = async (req: string) => (await admin("select from_date::text as f, to_date::text as t, days::float as d, status, note from leave_requests where id = $1", [req]))[0];

  const req = (await submit(MARIA, "2035-03-05", "full", "2035-03-06", "full")).rows[0].id;
  eq("two days to start with", await row(req), { f: "2035-03-05", t: "2035-03-06", d: 2, status: "pending", note: null });

  // the same counting as asking: Wed is a holiday, Fri closed
  ok("the person changes the dates", !(await edit(MARIA, req, "2035-03-05", "full", "2035-03-09", "full", " away ")).error);
  eq("holiday and closed day are not counted, note saved trimmed, still waiting", await row(req), { f: "2035-03-05", t: "2035-03-09", d: 3, status: "pending", note: "away" });
  ok("two different parts of one day are refused", code(await edit(MARIA, req, "2035-03-05", "am", "2035-03-05", "pm"), "bad_dates"));
  ok("a last day before the first is refused", code(await edit(MARIA, req, "2035-03-06", "full", "2035-03-05", "full"), "bad_dates"));
  ok("a weekend alone is refused", code(await edit(MARIA, req, "2035-03-10", "full", "2035-03-11", "full"), "no_days"));
  ok("the past is refused for yourself", code(await edit(MARIA, req, "2020-03-02", "full", "2020-03-02", "full"), "past_date"));
  ok("more than the balance is refused", code(await edit(MARIA, req, "2035-04-02", "full", "2035-06-29", "full"), "not_enough"));
  eq("a refused change leaves the request as it was", await row(req), { f: "2035-03-05", t: "2035-03-09", d: 3, status: "pending", note: "away" });

  // overlap ignores the request itself but not the others
  ok("moving onto its own days is fine", !(await edit(MARIA, req, "2035-03-06", "full", "2035-03-06", "full")).error);
  const other = (await submit(MARIA, "2035-03-12", "full", "2035-03-12", "full")).rows[0].id;
  ok("overlapping another request is refused", code(await edit(MARIA, req, "2035-03-12", "full", "2035-03-13", "full"), "overlap"));
  // balance counts the other waiting requests but not this one: 20 days, other takes 1, so 19 are left for this one
  ok("exactly the days left is allowed (20, less the closed day and the other waiting request)", !(await edit(MARIA, req, "2035-04-02", "full", "2035-04-25", "full")).error);
  ok("one more than the days left is refused", code(await edit(MARIA, req, "2035-04-02", "full", "2035-04-26", "full"), "not_enough"));

  // who may
  ok("a colleague cannot change it", code(await edit(JON, req, "2035-05-01", "full", "2035-05-01", "full"), "not_allowed"));
  ok("a stranger cannot", !!(await edit(STRANGER, req, "2035-05-01", "full", "2035-05-01", "full")).error);
  ok("an approver cannot change someone's request", code(await edit(APPR, req, "2035-05-01", "full", "2035-05-01", "full"), "not_allowed"));
  ok("HR changes anyone's", !(await edit(HR, req, "2035-05-02", "full", "2035-05-02", "full")).error);
  ok("the owner changes anyone's", !(await edit(OWNER, req, "2035-05-03", "full", "2035-05-03", "full")).error);
  ok("HR may set a past date for someone else", !(await edit(HR, req, "2034-05-02", "full", "2034-05-02", "full")).error);
  ok("not found", code(await edit(MARIA, id(99), "2035-05-01", "full", "2035-05-01", "full"), "not_found"));

  // only while waiting
  await as(APPR, "select public.leave_decide_request($1, true)", [req]);
  ok("an approved request cannot be changed", code(await edit(MARIA, req, "2035-05-01", "full", "2035-05-01", "full"), "not_pending"));
  ok("not even by HR", code(await edit(HR, req, "2035-05-01", "full", "2035-05-01", "full"), "not_pending"));
  await as(OWNER, "select public.leave_decide_request($1, false)", [other]);
  ok("a declined request cannot be changed", code(await edit(MARIA, other, "2035-05-01", "full", "2035-05-01", "full"), "not_pending"));

  // retract: the days go back
  const taken = Number((await admin("select -sum(days)::float as n from leave_ledger where member_id = $1 and ref = $2", [mariaId, req]))[0].n);
  ok("approving took days off", taken > 0);
  ok("the person retracts an approved request", !(await as(MARIA, "select public.leave_cancel_request($1)", [req])).error);
  eq("it is cancelled", (await row(req)).status, "cancelled");
  eq("the days are back (20, less the closed day)", (await admin("select public.leave_year_balance($1, 2035)::float as n", [mariaId]))[0], { n: 19 });
  ok("a cancelled request cannot be changed", code(await edit(MARIA, req, "2035-05-01", "full", "2035-05-01", "full"), "not_pending"));
  // a request that already started cannot be retracted by its owner, but HR can
  const started = (await as<{ id: string }>(HR, "select public.leave_submit_request($1, '2020-01-06', 'full', '2020-01-06', 'full', null, $2, false) as id", [org, jonId])).rows[0].id;
  ok("a person cannot retract a day that already started", code(await as(JON, "select public.leave_cancel_request($1)", [started]), "not_allowed"));
  ok("HR retracts it", !(await as(HR, "select public.leave_cancel_request($1)", [started])).error);

  // history shows the change
  ok("the change is in the history", Number((await admin("select count(*)::int as n from leave_audit where table_name = 'leave_requests' and action = 'UPDATE' and before->>'from_date' is distinct from after->>'from_date'"))[0].n) > 3);

  // link people: service functions only, their own requests only
  const lreq = (await admin("select public.leave_link_submit($1, '2035-06-04', 'full', '2035-06-05', 'full', null) as id", [linkId]))[0].id as string;
  ok("a link person's request waits", (await row(lreq)).status === "pending");
  await admin("select public.leave_link_edit($1, $2, '2035-06-04', 'full', '2035-06-06', 'full', 'x')", [linkId, lreq]);
  eq("a link person changes their own", await row(lreq), { f: "2035-06-04", t: "2035-06-06", d: 3, status: "pending", note: "x" });
  const jreq = (await submit(JON, "2035-07-02", "full", "2035-07-02", "full")).rows[0].id;
  let err = "";
  try { await admin("select public.leave_link_edit($1, $2, '2035-07-03', 'full', '2035-07-03', 'full', null)", [linkId, jreq]); } catch (e) { err = String(e); }
  ok("a link person cannot change someone else's", err.includes("not_allowed"));
  err = "";
  try { await admin("select public.leave_link_edit($1, $2, '2035-07-03', 'full', '2035-07-03', 'full', null)", [jonId, jreq]); } catch (e) { err = String(e); }
  ok("the link function refuses a person without a link", err.includes("not_allowed"));
  ok("signed-in people cannot call the link function", !!(await as(MARIA, "select public.leave_link_edit($1, $2, '2035-07-03', 'full', '2035-07-03', 'full', null)", [linkId, lreq])).error);
  ok("signed-in people cannot call the core", !!(await as(MARIA, "select public.leave_edit_core($1, $2, '2035-07-03', 'full', '2035-07-03', 'full', null)", [jreq, mariaId])).error);
  ok("signed-in people cannot call the rule check", !!(await as(MARIA, "select public.leave_request_check($1, $2, '2035-07-03', 'full', '2035-07-03', 'full')", [org, mariaId])).error);
  await admin("update leave_requests set status = 'approved' where id = $1", [lreq]);
  await admin("select public.leave_apply_request($1)", [lreq]);
  await admin("select public.leave_link_cancel($1, $2)", [linkId, lreq]);
  eq("a link person retracts an approved future request", (await row(lreq)).status, "cancelled");
  eq("their days are back", (await admin("select public.leave_year_balance($1, 2035)::float as n", [linkId]))[0], { n: 19 });

  // each end of a longer request is free (Mon 16 Apr and Tue 17 Apr 2035, no holidays)
  const flex = (await submit(JON, "2035-04-16", "pm", "2035-04-17", "pm")).rows[0]?.id;
  ok("afternoon to afternoon is allowed", !!flex);
  eq("0.5 + 0.5 is one day", (await row(flex)).d, 1);
  ok("morning to morning is allowed", !(await edit(JON, flex, "2035-04-16", "am", "2035-04-17", "am")).error);
  eq("still one day", (await row(flex)).d, 1);
  ok("morning to afternoon is allowed", !(await edit(JON, flex, "2035-04-16", "am", "2035-04-18", "pm")).error);
  eq("0.5 + 1 + 0.5 is two days", (await row(flex)).d, 2);
  ok("the other half days still overlap by part", code(await submit(JON, "2035-04-16", "am", "2035-04-16", "am"), "overlap"));
  ok("the free half is free", !(await submit(JON, "2035-04-16", "pm", "2035-04-16", "pm")).error);
  ok("sick leave uses the same rule", !(await as(JON, "select public.leave_report_sick($1, '2020-01-07', 'am', '2020-01-08', 'am', null, null)", [org])).error);
  eq("pending days add up (two for the long one, half a day, and one earlier)", (await admin("select public.leave_year_pending($1, 2035)::float as n", [jonId]))[0], { n: 3.5 });

  // closures: deducted from everyone, or absorbed by the company
  const bal = async (m: string) => Number((await admin("select public.leave_year_balance($1, 2035)::float as n", [m]))[0].n);
  const before = await bal(mariaId);
  const clo = (await as<{ id: string }>(HR, "insert into leave_closed_days (org_id, closed_date, part, name) values ($1, '2035-08-01', 'full', 'Summer day') returning id", [org])).rows[0]?.id;
  eq("a closure deducts by default", await bal(mariaId), before - 1);
  eq("the column says so", (await admin("select deducts from leave_closed_days where id = $1", [clo]))[0], { deducts: true });
  ok("HR switches it to absorbed", !(await as(HR, "update leave_closed_days set deducts = false where id = $1", [clo])).error);
  eq("the days go back to everyone", await bal(mariaId), before);
  eq("no closed line is left for it", (await admin("select count(*)::int as n from leave_ledger where ref = $1", [clo]))[0], { n: 0 });
  const absorbed = await submit(MARIA, "2035-08-01", "full", "2035-08-02", "full");
  eq("a request over an absorbed closure does not charge it either", (await row(absorbed.rows[0].id)).d, 1);
  ok("HR switches it back", !(await as(HR, "update leave_closed_days set deducts = true where id = $1", [clo])).error);
  eq("everyone is charged again", await bal(mariaId), before - 1);
  const absorbedNew = (await as<{ id: string }>(HR, "insert into leave_closed_days (org_id, closed_date, part, name, deducts) values ($1, '2035-09-03', 'am', 'Half', false) returning id", [org])).rows[0]?.id;
  eq("a new absorbed closure takes nothing", [await bal(mariaId), (await admin("select count(*)::int as n from leave_ledger where ref = $1", [absorbedNew]))[0]], [before - 1, { n: 0 }]);
  await admin("insert into leave_org_features (org_id, feature, enabled, source) values ($1, 'export', true, 'admin')", [org]);
  eq("the export lists it (the March company day, the summer day, the half day)", ((await as<{ leave_export: { closed: { deducts: boolean }[] } }>(OWNER, "select public.leave_export($1, 2035)", [org])).rows[0]?.leave_export.closed ?? []).map((c) => c.deducts), [true, true, false]);

  // the days in between: Mon 15 Oct to Tue 23 Oct 2035 (19 Oct is a Friday, 20 and 21 the weekend): 15-19 and 22-23 are working days
  eq("every request stored before counts as whole days in between", (await admin("select count(*)::int as n from leave_requests where mid_part <> 'full'"))[0], { n: 0 });
  const mrow = async (r: string) => (await admin("select mid_part, days::float as d, status from leave_requests where id = $1", [r]))[0];
  const submitMid = (u: string, a: string, fp: string, b: string, tp: string, mp: string) => as<{ id: string }>(u, "select public.leave_submit_request($1, $2, $3, $4, $5, null, null, false, $6) as id", [org, a, fp, b, tp, mp]);
  const editMid = (u: string, r: string, a: string, fp: string, b: string, tp: string, mp: string) => as(u, "select public.leave_edit_request($1, $2, $3, $4, $5, null, $6)", [r, a, fp, b, tp, mp]);
  const jonBal = async () => Number((await admin("select public.leave_year_balance($1, 2035)::float as n", [jonId]))[0].n);
  const allPm = await submitMid(JON, "2035-10-15", "pm", "2035-10-23", "pm", "pm");
  ok("every afternoon for a week and a bit is accepted", !!allPm.rows[0]?.id);
  const A = allPm.rows[0].id;
  eq("seven working days at half a day each, middle part stored", await mrow(A), { mid_part: "pm", d: 3.5, status: "pending" });
  ok("a whole-day request inside it overlaps", code(await submit(JON, "2035-10-17", "full", "2035-10-17", "full"), "overlap"));
  ok("an afternoon in the middle overlaps", code(await submit(JON, "2035-10-17", "pm", "2035-10-17", "pm"), "overlap"));
  ok("a whole-day request over the weekend and a Friday overlaps too", code(await submit(JON, "2035-10-19", "full", "2035-10-21", "full"), "overlap"));
  const B = await submit(JON, "2035-10-17", "am", "2035-10-17", "am");
  ok("the free mornings are free (am does not overlap pm)", !!B.rows[0]?.id);
  ok("every morning over the same period overlaps while one morning is taken", code(await submitMid(JON, "2035-10-15", "am", "2035-10-23", "am", "am"), "overlap")); // 17 am is taken by B
  ok("moving the afternoons to mornings is refused while a morning is taken", code(await editMid(JON, A, "2035-10-15", "pm", "2035-10-23", "pm", "am"), "overlap"));
  ok("take the morning request back", !(await as(JON, "select public.leave_cancel_request($1)", [B.rows[0].id])).error);
  const M = await submitMid(JON, "2035-10-15", "am", "2035-10-23", "am", "am");
  ok("every morning next to every afternoon is allowed", !!M.rows[0]?.id);
  eq("also 3.5 days", (await mrow(M.rows[0].id)).d, 3.5);
  ok("a whole-day request against the mornings still overlaps", code(await submit(JON, "2035-10-22", "full", "2035-10-22", "full"), "overlap"));
  ok("take the mornings back", !(await as(JON, "select public.leave_cancel_request($1)", [M.rows[0].id])).error);
  // edit
  ok("the afternoons become whole days in between", !(await editMid(JON, A, "2035-10-15", "pm", "2035-10-23", "pm", "full")).error);
  eq("0.5 + 4 + 1 + 0.5", await mrow(A), { mid_part: "full", d: 6, status: "pending" });
  ok("a middle part that is not whole, morning or afternoon is refused", code(await editMid(JON, A, "2035-10-15", "pm", "2035-10-23", "pm", "late"), "bad_dates"));
  ok("back to afternoons", !(await editMid(JON, A, "2035-10-15", "pm", "2035-10-23", "pm", "pm")).error);
  eq("3.5 again", (await mrow(A)).d, 3.5);
  ok("two days have no days in between: the part is stored as whole", !(await editMid(JON, A, "2035-10-15", "pm", "2035-10-16", "pm", "am")).error);
  eq("1 day, whole in between", await mrow(A), { mid_part: "full", d: 1, status: "pending" });
  ok("back to the long afternoons", !(await editMid(JON, A, "2035-10-15", "pm", "2035-10-23", "pm", "pm")).error);
  // approve, balance, retract
  const balBefore = await jonBal();
  ok("an approver approves it", !(await as(APPR, "select public.leave_decide_request($1, true)", [A])).error);
  eq("approving took 3.5 days", await jonBal(), balBefore - 3.5);
  eq("the ledger line is 3.5", (await admin("select -sum(days)::float as n from leave_ledger where ref = $1 and kind = 'taken'", [A]))[0], { n: 3.5 });
  ok("an approved afternoon range still blocks a whole day", code(await submit(JON, "2035-10-18", "full", "2035-10-18", "full"), "overlap"));
  ok("and still lets the morning in", !(await submit(JON, "2035-10-18", "am", "2035-10-18", "am")).error);
  ok("the person retracts it", !(await as(JON, "select public.leave_cancel_request($1)", [A])).error);
  eq("the days are back", await jonBal(), balBefore);
  // the calendar and the export carry the part
  const cal = (await as<{ mid_part: string; request_id: string }>(JON, "select request_id, mid_part from leave_team_calendar($1, '2035-10-01', '2035-10-31')", [org])).rows;
  ok("the team calendar returns the middle part", cal.length > 0 && cal.every((c) => ["full", "am", "pm"].includes(c.mid_part)));
  const A2 = (await submitMid(JON, "2035-11-05", "pm", "2035-11-09", "pm", "pm")).rows[0].id;
  await as(APPR, "select public.leave_decide_request($1, true)", [A2]);
  eq("the calendar says pm for it", (await as<{ mid_part: string }>(JON, "select mid_part from leave_team_calendar($1, '2035-11-01', '2035-11-30') where request_id = $2", [org, A2])).rows[0], { mid_part: "pm" });
  const exp = (await as<{ leave_export: { vacation: { mid_part: string; from_date: string }[] } }>(OWNER, "select public.leave_export($1, 2035)", [org])).rows[0]?.leave_export.vacation ?? [];
  eq("the export lists it", exp.find((v) => v.from_date === "2035-11-05")?.mid_part, "pm");
  // link people
  const lm = (await admin("select public.leave_link_submit($1, '2035-12-03', 'am', '2035-12-07', 'am', null, 'am') as id", [linkId]))[0].id as string;
  eq("a link person asks for every morning", await mrow(lm), { mid_part: "am", d: 2.5, status: "pending" });
  await admin("select public.leave_link_edit($1, $2, '2035-12-03', 'am', '2035-12-07', 'am', null, 'pm')", [linkId, lm]);
  eq("and changes it to afternoons in between", (await mrow(lm)).mid_part, "pm");
  ok("signed-in people cannot call the new submit core", !!(await as(JON, "select public.leave_submit_core($1, $2, '2035-12-10', 'full', '2035-12-12', 'full', null, null, false, 'pm')", [org, jonId])).error);

  // HR who may approve their own (Mixed mode): waits in Approvals unless "Approve right away" is ticked
  await admin("insert into leave_org_features (org_id, feature, enabled, source) values ($1, 'self_approve', true, 'admin')", [org]);
  await admin("update leave_orgs set approval_mode = 'mixed' where id = $1", [org]);
  await admin("update leave_members set approves_own = true where org_id = $1 and email = 'ana@example.com'", [org]);
  const hrAsk = (now: boolean, d: string) => as<{ id: string }>(HR, "select public.leave_submit_request($1, $2, 'full', $2, 'full', null, null, $3) as id", [org, d, now]);
  const h1 = (await hrAsk(false, "2036-02-04")).rows[0].id;
  eq("HR's own request waits when right away is not ticked", (await admin("select status from leave_requests where id = $1", [h1]))[0].status, "pending");
  const h2 = (await hrAsk(true, "2036-02-05")).rows[0].id;
  eq("and is approved when it is ticked", (await admin("select status from leave_requests where id = $1", [h2]))[0].status, "approved");
  const j1 = (await as<{ id: string }>(JON, "select public.leave_submit_request($1, '2036-02-06', 'full', '2036-02-06', 'full', null, null, true) as id", [org])).rows[0].id;
  eq("someone who may not approve their own cannot approve right away", (await admin("select status from leave_requests where id = $1", [j1]))[0].status, "pending");

  // carry-forward: with "carry every unused day" on (the default) the limit does not stop days carrying; off, only the limit carries
  const carryOf = async () => Number((await admin("select coalesce(sum(days), 0)::float as n from leave_ledger where member_id = $1 and year = 2040 and kind = 'carry'", [jonId]))[0].n);
  await admin("insert into leave_ledger (org_id, member_id, year, kind, days) values ($1, $2, 2039, 'allowance', 20)", [org, jonId]);
  await admin("update leave_orgs set carry_limit = 5 where id = $1", [org]);
  await admin("select public.leave_jobs_for($1, '2040-01-05')", [org]);
  ok("over the limit still carries everything by default (the 20 days plus the half-year bonus)", (await carryOf()) >= 20);
  await admin("delete from leave_ledger where member_id = $1 and year = 2040 and kind in ('carry', 'allowance')", [jonId]);
  await admin("update leave_orgs set carry_all = false where id = $1", [org]);
  await admin("select public.leave_jobs_for($1, '2040-01-05')", [org]);
  eq("with it switched off only the limit carries", await carryOf(), 5);

  if (fail) { console.error(`${fail} failed`); process.exit(1); }
  console.log("leave edit db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
