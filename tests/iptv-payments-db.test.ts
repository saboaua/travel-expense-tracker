// Runs migration_iptv_payments on a real Postgres engine (PGlite): existing subscriptions become one paid period,
// a renewal starts a pending period with the last price/fee/rate, admin-only access, link checks, safe to run twice.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ADMIN, A] = [id(1), id(2)];

async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []): Promise<{ rows: T[]; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return { rows: (await db.query<T>(sql, params)).rows }; }
  catch (e) { return { rows: [], error: e instanceof Error ? e.message : String(e) }; }
  finally { await db.exec("reset role"); }
}
const admin = async (sql: string, params: unknown[] = []) => { await db.exec("reset role"); return (await db.query(sql, params)).rows as Record<string, unknown>[]; };
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

async function main() {
  await db.exec(readFileSync("tests/sharing/stub.sql", "utf8"));
  for (const f of ["migration_subscriptions", "migration_iptv_customers", "migration_iptv_manage", "migration_iptv_device_details"]) await db.exec(readFileSync(`supabase/${f}.sql`, "utf8"));
  await admin("insert into roles (key, permissions, known_features) values ('user', array[]::text[], array[]::text[]), ('admin', array[]::text[], array[]::text[]) on conflict do nothing");
  for (const [uid, name, role] of [[ADMIN, "owner", "admin"], [A, "alice", "user"]]) {
    await admin("insert into auth.users (id, email) values ($1, $2)", [uid, `${name}@example.com`]);
    await admin("insert into profiles (id, first_name, email, role) values ($1, $2, $3, $4)", [uid, name, `${name}@example.com`, role]);
  }
  const cu = (await admin("insert into iptv_customers (name, created_by) values ('Carlos', $1) returning id", [ADMIN]))[0].id as string;
  const sub = (await admin("insert into iptv_clients (created_by, customer_id, plan, date_subscribed, frequency, expire_date) values ($1, $2, 'Premium', '2026-01-12', 'yearly', '2027-01-12') returning id", [ADMIN, cu]))[0].id as string;

  await db.exec(readFileSync("supabase/migration_iptv_payments.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_iptv_payments.sql", "utf8")); // twice is fine
  const first = await admin("select status, price_awg, fee_usd, paid_amount_awg, period_start, period_end from iptv_payments where client_id = $1", [sub]);
  eq("an existing subscription becomes one paid period", first.length, 1);
  eq("it is paid, with no amounts", [first[0].status, first[0].price_awg, first[0].fee_usd, first[0].paid_amount_awg], ["paid", null, null, null]);
  eq("its period is the subscription's", [day(first[0].period_start), day(first[0].period_end)], ["2026-01-12", "2027-01-12"]);

  // the admin enters the amounts of the current period; a renewal then starts the next one with the same details, pending
  await admin("update iptv_payments set price_awg = 150, fee_usd = 60, rate = 1.79, paid_amount_awg = 150, paid_on = '2026-01-12' where client_id = $1", [sub]);
  await as(ADMIN, "select iptv_renew($1, '2027-01-05')", [sub]);
  const rows = await admin("select status, price_awg, fee_usd, rate, paid_amount_awg, period_start, period_end, renewal_id from iptv_payments where client_id = $1 order by period_start", [sub]);
  eq("a renewal adds a period", rows.length, 2);
  eq("the new period is pending with the last price, fee and rate", [rows[1].status, Number(rows[1].price_awg), Number(rows[1].fee_usd), Number(rows[1].rate), rows[1].paid_amount_awg], ["pending", 150, 60, 1.79, null]);
  eq("it covers the renewed period", [day(rows[1].period_start), day(rows[1].period_end)], ["2027-01-05", "2028-01-12"]);
  ok("it is linked to the renewal", rows[1].renewal_id != null);

  ok("a normal user sees no payments", (await as(A, "select * from iptv_payments")).rows.length === 0);
  ok("a normal user cannot add one", !!(await as(A, "insert into iptv_payments (client_id, period_start, period_end) values ($1, '2027-01-01', '2028-01-01')", [sub])).error);
  eq("the admin sees both", (await as(ADMIN, "select id from iptv_payments")).rows.length, 2);
  ok("a negative price is refused", !!(await as(ADMIN, "update iptv_payments set price_awg = -1 where client_id = $1", [sub])).error);
  ok("a bad status is refused", !!(await as(ADMIN, "update iptv_payments set status = 'later' where client_id = $1", [sub])).error);

  ok("the provider links accept https", !(await as(ADMIN, "update app_settings set iptv_provider_name = 'StreamHub', iptv_provider_reset_url = 'https://example.com/reset', iptv_provider_web_url = 'https://example.com'")).error);
  ok("a link that is not http(s) is refused", !!(await as(ADMIN, "update app_settings set iptv_provider_web_url = 'javascript:alert(1)'")).error);

  await admin("delete from iptv_clients where id = $1", [sub]);
  eq("deleting a subscription removes its payments", Number((await admin("select count(*)::int as n from iptv_payments"))[0].n), 0);

  console.log(fail ? `${fail} FAILED` : "iptv-payments-db: all checks passed");
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
