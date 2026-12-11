// Runs migration_jobs_3 (after jobs_1 and 2) on a real Postgres engine (PGlite): the booking link: settings, the Pro gate, open times, requests, tracking and cancel, safe to run twice.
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
  for (const f of ["migration_leave_1", "migration_leave_9", "migration_leave_11"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await db.exec(readFileSync("supabase/migration_schedule_1.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_schedule_1.sql", "utf8"));
  await db.exec("do $$ begin if to_regprocedure('public.leave_org_locked(uuid)') is null then create function public.leave_org_locked(p_org uuid) returns boolean language sql stable as 'select false'; end if; end $$");
  await db.exec(readFileSync("supabase/migration_jobs_1.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_1.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_2.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_2.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_3.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_3.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Construction', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  const add = (e: string, role: string) => as<{ id: string }>(OWNER, `select public.leave_add_member('${org}', '${e}', '${role}') as id`);
  const m: Record<string, string> = {};
  for (const [u, role] of [[HR, "hr"], [BOSS, "approver"], [MARIA, "employee"], [JON, "employee"]] as const) { m[u] = (await add(`${email(u)}@example.com`, role)).rows[0].id; await as(u, "select public.leave_claim_invites()"); }

  const today = (await admin("select (now() at time zone 'America/Aruba')::date::text as d"))[0].d as string;
  const plus = async (n: number) => (await admin("select ($1::date + $2::int)::text as d", [today, n]))[0].d as string;
  const save = (u: string, enabled: boolean, slug: string, days = "{1,2,3,4,5,6,7}", open = "08:00", close = "16:00", slot = 120, cap = 1, notice = 1, kinds = "{}") =>
    as(u, `select public.booking_save('${org}', ${enabled}, '${slug}', '${days}'::int[], '${open}', '${close}', ${slot}, ${cap}, ${notice}, 60, '${kinds}'::text[], ' Welcome ')`);

  // settings: who, and the Pro gate
  ok("an employee cannot save booking settings", !!(await save(MARIA, false, "cool-breeze")).error);
  ok("a stranger cannot", !!(await save(STRANGER, false, "cool-breeze")).error);
  ok("settings can be saved switched off on a free plan", !(await save(OWNER, false, "cool-breeze")).error);
  ok("switching it on needs Business Pro", String((await save(OWNER, true, "cool-breeze")).error).includes("plan_feature"));
  await admin("update leave_org_plans set plan = 'paid', source = 'paid' where org_id = $1", [org]);
  ok("a manager switches it on with Pro", !(await save(BOSS, true, "cool-breeze")).error);
  ok("a slug must be short words and dashes", String((await save(OWNER, true, "Bad Slug!")).error).includes("bad_slug"));
  ok("an enabled link needs a slug", String((await save(OWNER, true, "")).error).includes("bad_slug"));
  ok("opening must come before closing", String((await save(OWNER, true, "cool-breeze", "{1}", "16:00", "08:00")).error).includes("bad_hours"));
  const other = (await as(STRANGER, "select public.leave_create_org('Other Co') as id")).rows[0].id as string;
  await admin("update leave_org_plans set plan = 'paid', source = 'paid' where org_id = $1", [other]);
  ok("a slug is unique across businesses", String((await as(STRANGER, `select public.booking_save('${other}', true, 'cool-breeze', '{1}', '08:00', '16:00', 60, 1, 1, 60, '{}', null)`)).error).includes("slug_taken"));
  eq("managers read the settings, employees do not", [(await as(HR, "select count(*)::int as n from job_booking")).rows[0], (await as(MARIA, "select count(*)::int as n from job_booking")).rows[0]], [{ n: 1 }, { n: 0 }]);
  ok("the public functions are not open to signed-in users", !!(await as(OWNER, "select public.booking_info('cool-breeze')")).error);

  // the public page
  const info = (await admin("select public.booking_info('cool-breeze') as i"))[0].i as Record<string, unknown>;
  eq("the public page sees the business and its rules, not its people", [info.name, Object.keys(info).sort().join()], ["Harbor Construction", "address,email,intro,kinds,logo,min_notice_days,name,phone,slot_minutes,timezone,today,horizon_days,trade,work_days".split(",").sort().join()]);
  eq("an unknown link says nothing", (await admin("select public.booking_info('nope-nope') as i"))[0].i, null);
  eq("a switched-off link says nothing", (await (async () => { await save(OWNER, false, "cool-breeze"); return admin("select public.booking_info('cool-breeze') as i"); })())[0].i, null);
  await save(OWNER, true, "cool-breeze");

  // open times: 08:00, 10:00, 12:00, 14:00 each day (2 hour slots, 08:00 to 16:00), from tomorrow
  const day = (await plus(3));
  const slots = async (d: string) => (await admin("select slot_start::text as t, slot_open as o from booking_slots('cool-breeze', $1, $1)", [d])) as { t: string; o: boolean }[];
  eq("four open slots a day", (await slots(day)).map((s) => [s.t.slice(0, 5), s.o]), [["08:00", true], ["10:00", true], ["12:00", true], ["14:00", true]]);
  eq("today is not open (a day's notice)", (await slots(today)).every((s) => !s.o), true);
  eq("beyond the horizon is not open", (await slots(await plus(70))).every((s) => !s.o), true);
  ok("a stretch is at most two months", !!(await admin("select * from booking_slots('cool-breeze', $1, $2)", [today, await plus(90)]).catch((e) => ({ error: e })) as unknown as { error?: unknown }).error);

  // a request
  const req = (d: string, t: string, name = "Maria Croes", phone = "+297 555 0101", kind = "install") => admin("select public.booking_request('cool-breeze', $1, $2, 'maria@example.com', 'Wayaca 12', $3, $4, $5, 'Second floor') as t", [name, phone, kind, d, t]);
  const r1 = await req(day, "10:00");
  const token = r1[0].t as string;
  eq("a request gives a tracking code", token.length, 32);
  eq("it waits as a request from the link", (await admin("select status, source, start_time::text as s, end_time::text as e, address from jobs where request_token = $1", [token]))[0], { status: "requested", source: "link", s: "10:00:00", e: "12:00:00", address: "Wayaca 12" });
  eq("the client was added", (await admin("select name, phone from job_clients where org_id = $1 and name = 'Maria Croes'", [org]))[0], { name: "Maria Croes", phone: "+297 555 0101" });
  eq("that slot is now taken", (await slots(day)).find((s) => s.t.startsWith("10:00"))?.o, false);
  eq("an overlapping neighbour is not free either only if it overlaps", (await slots(day)).map((s) => s.o), [true, false, true, true]);
  ok("booking a taken slot is refused", String((await req(day, "10:00", "Someone Else", "+297 555 0202").catch((e) => e))).includes("slot_taken"));
  await req(day, "12:00", "Maria C.", "297-555-0101");
  eq("the same phone number is the same client", (await admin("select count(*)::int as n from job_clients where org_id = $1 and name like 'Maria%'", [org]))[0], { n: 1 });
  ok("a third request in an hour from one phone is allowed, a fourth is not", !!(await req(day, "14:00", "M", "297 555 0101")) && String(await req(await plus(4), "08:00", "M", "2975550101").catch((e) => e)).includes("busy"));
  ok("a bad phone is refused", String(await req(await plus(4), "08:00", "X", "12").catch((e) => e)).includes("bad_input"));
  ok("a bad kind is refused", String(await req(await plus(4), "08:00", "X", "+297 555 0303", "Bad Kind!").catch((e) => e)).includes("bad_input"));
  ok("a time that is not a slot is refused", String(await req(await plus(4), "09:00", "X", "+297 555 0303").catch((e) => e)).includes("slot_taken"));

  // more people at once
  await save(OWNER, true, "cool-breeze", "{1,2,3,4,5,6,7}", "08:00", "16:00", 120, 2);
  eq("with two crews the same slot takes a first booking", String((await req(await plus(5), "08:00", "A One", "+297 555 1001"))[0].t).length, 32);
  eq("a second booking fits", String((await req(await plus(5), "08:00", "B Two", "+297 555 1002"))[0].t).length, 32);
  ok("and a third is refused", String(await req(await plus(5), "08:00", "C Three", "+297 555 1003").then(() => "ok", (e) => e)).includes("slot_taken"));

  // working days and closed days
  const target = await plus(6);
  const isodow = (await admin("select extract(isodow from $1::date)::int as d", [target]))[0].d as number;
  await save(OWNER, true, "cool-breeze", `{${[1, 2, 3, 4, 5, 6, 7].filter((d) => d !== isodow).join(",")}}`, "08:00", "16:00", 120, 2);
  eq("a day that is not a working day is closed", (await slots(target)).every((s) => !s.o), true);
  await save(OWNER, true, "cool-breeze", "{1,2,3,4,5,6,7}", "08:00", "16:00", 120, 2);
  const closed = await plus(7);
  await admin("insert into leave_closed_days (org_id, closed_date, part, name) values ($1, $2, 'full', 'Company day')", [org, closed]);
  eq("a day the business is closed is not open", (await slots(closed)).every((s) => !s.o), true);
  await save(OWNER, true, "cool-breeze", "{1,2,3,4,5,6,7}", "08:00", "16:00", 120, 2, 1, "{install}");
  ok("a type that is not offered is refused", String(await req(await plus(8), "08:00", "Z", "+297 555 2002", "repair").catch((e) => e)).includes("bad_input"));
  ok("an offered type is fine", !!(await req(await plus(8), "08:00", "Z", "+297 555 2002", "install")));

  // the owner confirms, the client tracks
  const st = (await admin("select public.booking_status($1) as s", [token]))[0].s as Record<string, unknown>;
  eq("the client sees the request and the business, not the staff", [st.status, st.kind, st.client_name, (st.business as { name: string }).name, "who" in st], ["requested", "install", "Maria Croes", "Harbor Construction", false]);
  eq("a wrong code says nothing", (await admin("select public.booking_status('abcdefabcdefabcdefabcdefabcdefab') as s"))[0].s, null);
  eq("a short code says nothing", (await admin("select public.booking_status('abc') as s"))[0].s, null);
  eq("the owner sees the request in the list with its code, an employee does not", [((await as(OWNER, `select request_token from jobs_list('${org}', '${day}', '${day}') where source = 'link' limit 1`)).rows[0] as { request_token: string }).request_token, (await as(MARIA, `select count(*)::int as n from jobs_list('${org}', '${day}', '${day}')`)).rows[0]], [token, { n: 0 }]);
  await as(HR, `update jobs set status = 'scheduled', assigned_member_id = '${m[MARIA]}' where request_token = '${token}'`);
  eq("a confirmed visit shows as scheduled to the client", ((await admin("select public.booking_status($1) as s", [token]))[0].s as { status: string }).status, "scheduled");
  eq("the assigned employee reads the job but not the client's tracking code", (await as(MARIA, `select request_token from jobs_list('${org}', '${day}', '${day}')`)).rows, [{ request_token: null }]);

  // cancel
  ok("the client cancels a confirmed visit that is ahead", !(await admin("select public.booking_cancel($1)", [token]).then(() => ({ error: undefined }), (e) => ({ error: e }))).error);
  eq("and it is cancelled, freeing the slot", [(await admin("select status from jobs where request_token = $1", [token]))[0], (await slots(day)).find((s) => s.t.startsWith("10:00"))?.o], [{ status: "cancelled" }, true]);
  ok("a cancelled visit cannot be cancelled again", String(await admin("select public.booking_cancel($1)", [token]).then(() => "ok", (e) => e)).includes("not_allowed"));
  ok("a wrong code cannot cancel", String(await admin("select public.booking_cancel('abcdefabcdefabcdefabcdefabcdefab')").then(() => "ok", (e) => e)).includes("not_found"));

  // a plan that ends turns the link off
  await admin("update leave_org_plans set plan = 'free', source = 'free' where org_id = $1", [org]);
  eq("when the plan ends the public page goes quiet", (await admin("select public.booking_info('cool-breeze') as i"))[0].i, null);
  ok("and requests are refused", String(await req(await plus(9), "08:00", "Q", "+297 555 4004").catch((e) => e)).includes("not_found"));

  if (fail) process.exit(1);
  console.log("booking db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
