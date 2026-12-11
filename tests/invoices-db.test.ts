// Runs migration_jobs_2 (after jobs_1) on a real Postgres engine (PGlite): invoices: numbering, totals, who may use them, the Pro gate, locking, paid and receipt, safe to run twice.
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
  await db.exec(readFileSync("supabase/migration_jobs_2.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_jobs_2.sql", "utf8")); // twice is fine

  const org = (await as(OWNER, "select public.leave_create_org('Harbor Construction', 'AW', 'America/Aruba', false) as id")).rows[0].id as string;
  const add = (e: string, role: string) => as<{ id: string }>(OWNER, `select public.leave_add_member('${org}', '${e}', '${role}') as id`);
  const m: Record<string, string> = {};
  for (const [u, role] of [[HR, "hr"], [BOSS, "approver"], [MARIA, "employee"], [JON, "employee"]] as const) { m[u] = (await add(`${email(u)}@example.com`, role)).rows[0].id; await as(u, "select public.leave_claim_invites()"); }

  const cl = async (name: string) => { await admin("insert into job_clients (org_id, name) values ($1, $2)", [org, name]); return (await admin("select id from job_clients where name = $1", [name]))[0].id as string; };
  const maria = await cl("Maria Croes");
  const lines = JSON.stringify([{ kind: "labor", description: "Install, 2 techs", qty: 5, unit_price: 75 }, { kind: "material", description: "Split 18,000 BTU", qty: 1, unit_price: 1450 }, { kind: "material", description: "Copper pipe", qty: 4.5, unit_price: 30 }]);
  const save = (u: string, client: string, id: string | null = null, tax = 0, discount = 0, ls = lines) => as<{ id: string }>(u, `select public.invoice_save('${org}', ${id ? `'${id}'` : "null"}, '${client}', null, '2026-12-14', null, 'AWG', ${tax}, ${discount}, ' Thanks ', '${ls}'::jsonb) as id`);

  ok("a free business cannot save an invoice", String((await save(OWNER, maria)).error).includes("plan_feature"));
  await admin("update leave_org_plans set plan = 'paid', source = 'paid' where org_id = $1", [org]);
  const a = await save(OWNER, maria);
  ok("a paid business saves an invoice", !a.error);
  const inv = a.rows[0].id;
  eq("the first invoice is number 1, total is the sum of the lines", (await admin("select number, total::float as total, notes, status from invoices where id = $1", [inv]))[0], { number: 1, total: 1960, notes: "Thanks", status: "draft" });
  eq("three lines are saved in order", (await admin("select description from invoice_lines where invoice_id = $1 order by sort", [inv])).map((r) => r.description), ["Install, 2 techs", "Split 18,000 BTU", "Copper pipe"]);
  const b = await save(HR, maria, null, 10, 100);
  eq("the next invoice is number 2; discount first, then tax", (await admin("select number, total::float as total from invoices where id = $1", [b.rows[0].id]))[0], { number: 2, total: 2046 });
  ok("an employee cannot save an invoice", !!(await save(MARIA, maria)).error);
  ok("a stranger cannot save an invoice", !!(await save(STRANGER, maria)).error);
  ok("an invoice needs at least one line", String((await save(OWNER, maria, null, 0, 0, "[]")).error).includes("no_lines"));
  ok("a line needs a quantity above zero", !!(await save(OWNER, maria, null, 0, 0, JSON.stringify([{ kind: "other", description: "x", qty: 0, unit_price: 5 }]))).error);
  ok("a line cannot have a negative price", !!(await save(OWNER, maria, null, 0, 0, JSON.stringify([{ kind: "other", description: "x", qty: 1, unit_price: -5 }]))).error);
  ok("tax is at most 100", !!(await save(OWNER, maria, null, 101)).error);
  const foreign = await (async () => { const o2 = (await as(STRANGER, "select public.leave_create_org('Other Co') as id")).rows[0].id as string; await admin("insert into job_clients (org_id, name) values ($1, 'Foreign')", [o2]); return (await admin("select id from job_clients where name = 'Foreign'"))[0].id as string; })();
  ok("a client of another business cannot be billed here", !!(await save(OWNER, foreign)).error);

  // editing replaces the lines and recalculates
  const edited = await save(BOSS, maria, inv, 0, 0, JSON.stringify([{ kind: "labor", description: "Service", qty: 2, unit_price: 80 }]));
  ok("an invoice can be edited while it is a draft", !edited.error);
  eq("the lines and total follow", (await admin("select i.total::float as total, (select count(*)::int from invoice_lines l where l.invoice_id = i.id) as n from invoices i where i.id = $1", [inv]))[0], { total: 160, n: 1 });

  // who reads them
  eq("a manager reads the invoices", (await as(HR, "select count(*)::int as n from invoices")).rows[0], { n: 2 });
  eq("an employee reads none", (await as(MARIA, "select count(*)::int as n from invoices")).rows[0], { n: 0 });
  eq("an employee reads no lines", (await as(MARIA, "select count(*)::int as n from invoice_lines")).rows[0], { n: 0 });
  ok("nobody writes an invoice directly", !!(await as(OWNER, `insert into invoices (org_id, number, client_id, total) values ('${org}', 99, '${maria}', 1)`)).error);
  eq("a direct update changes nothing", (await as(OWNER, "update invoices set total = 1 returning id")).rows.length, 0);

  // status, paid, receipt
  ok("a draft can be marked sent", !(await as(OWNER, `select public.invoice_set_status('${inv}', 'sent')`)).error);
  ok("an employee cannot change the status", !!(await as(MARIA, `select public.invoice_set_status('${inv}', 'sent')`)).error);
  ok("a status must exist", !!(await as(OWNER, `select public.invoice_set_status('${inv}', 'paid')`)).error);
  ok("a sent invoice cannot be deleted", (await as(OWNER, `delete from invoices where id = '${inv}' returning id`)).rows.length === 0);
  ok("a draft can be deleted", (await as(OWNER, `delete from invoices where id = '${b.rows[0].id}' returning id`)).rows.length === 1);
  ok("a payment method must be one we know", !!(await as(OWNER, `select public.invoice_pay('${inv}', '2026-12-15', 'bitcoin', null)`)).error);
  ok("an employee cannot record a payment", !!(await as(MARIA, `select public.invoice_pay('${inv}', '2026-12-15', 'cash', null)`)).error);
  ok("the owner records a payment", !(await as(OWNER, `select public.invoice_pay('${inv}', '2026-12-15', 'transfer', ' Ref 8841 ')`)).error);
  eq("it becomes a receipt with the details", (await admin("select status, paid_on::text as paid_on, paid_method, paid_note from invoices where id = $1", [inv]))[0], { status: "paid", paid_on: "2026-12-15", paid_method: "transfer", paid_note: "Ref 8841" });
  ok("a paid invoice is locked", String((await save(OWNER, maria, inv)).error).includes("invoice_locked"));
  ok("a paid invoice cannot be voided", String((await as(OWNER, `select public.invoice_set_status('${inv}', 'void')`)).error).includes("invoice_locked"));
  ok("a payment can be undone", !(await as(OWNER, `select public.invoice_unpay('${inv}')`)).error);
  eq("and it is sent again, without payment details", (await admin("select status, paid_on, paid_method from invoices where id = $1", [inv]))[0], { status: "sent", paid_on: null, paid_method: null });
  ok("an invoice can be voided (its number stays taken)", !(await as(OWNER, `select public.invoice_set_status('${inv}', 'void')`)).error);
  const c = await save(OWNER, maria);
  eq("a voided invoice keeps its number, and a deleted draft's number is free again", (await admin("select number from invoices where id = $1", [c.rows[0].id]))[0], { number: 2 });

  // materials list and business details
  ok("a manager adds a material", !(await as(BOSS, `insert into job_materials (org_id, name, unit, price) values ('${org}', 'Copper pipe', 'm', 30)`)).error);
  ok("an employee cannot add a material", !!(await as(MARIA, `insert into job_materials (org_id, name, price) values ('${org}', 'x', 1)`)).error);
  ok("a price cannot be negative", !!(await as(OWNER, `insert into job_materials (org_id, name, price) values ('${org}', 'x', -1)`)).error);
  eq("an employee reads no materials", (await as(MARIA, "select count(*)::int as n from job_materials")).rows[0], { n: 0 });
  ok("an employee cannot set the business details", !!(await as(MARIA, `select public.jobs_set_profile('${org}', '1', 'a@b.co', 'x', 'y', 'USD')`)).error);
  ok("HR cannot set the business details", !!(await as(HR, `select public.jobs_set_profile('${org}', '1', 'a@b.co', 'x', 'y', 'USD')`)).error);
  ok("the owner sets the business details", !(await as(OWNER, `select public.jobs_set_profile('${org}', '+297 555 0100', 'hi@coolbreeze.aw', 'Oranjestad', 'Aruba Bank 123456', 'usd')`)).error);
  eq("and they are saved", (await admin("select contact_phone, pay_instructions, currency from leave_orgs where id = $1", [org]))[0], { contact_phone: "+297 555 0100", pay_instructions: "Aruba Bank 123456", currency: "USD" });

  if (fail) process.exit(1);
  console.log("invoices db ok");
}
main().catch((e) => { console.error(e); process.exit(1); });
