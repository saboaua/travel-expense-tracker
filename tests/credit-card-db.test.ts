// Runs migration_credit_card on a real Postgres engine (PGlite): the shared rate, own rows only, one automatic payment a month, safe to run twice.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let fail = 0;
const ok = (m: string, cond: unknown) => { if (!cond) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [A, B] = [id(1), id(2)];
async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []): Promise<{ rows: T[]; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return { rows: (await db.query<T>(sql, params)).rows }; }
  catch (e) { return { rows: [], error: e instanceof Error ? e.message : String(e) }; }
  finally { await db.exec("reset role"); }
}
const admin = async (sql: string, params: unknown[] = []) => { await db.exec("reset role"); return (await db.query(sql, params)).rows as Record<string, unknown>[]; };

async function main() {
  await db.exec(readFileSync("tests/sharing/stub.sql", "utf8"));
  for (const uid of [A, B]) await admin("insert into auth.users (id, email) values ($1, $2)", [uid, `${uid}@example.com`]);
  const has = (await admin("select count(*)::int as n from app_settings"))[0].n as number;
  if (!has) await admin("insert into app_settings (id) values (1)");
  await db.exec(readFileSync("supabase/migration_credit_card.sql", "utf8"));
  await db.exec(readFileSync("supabase/migration_credit_card.sql", "utf8")); // twice is fine

  eq("the rate starts at the peg", Number((await admin("select usd_awg_rate from app_settings limit 1"))[0].usd_awg_rate), 1.79);

  ok("a person adds a payment", !(await as(A, "insert into credit_card_payments (user_id, amount, currency) values ($1, 400, 'AWG')", [A])).error);
  ok("USD is allowed", !(await as(A, "insert into credit_card_payments (user_id, amount, currency) values ($1, 50, 'USD')", [A])).error);
  ok("another currency is refused", !!(await as(A, "insert into credit_card_payments (user_id, amount, currency) values ($1, 5, 'EUR')", [A])).error);
  ok("a zero payment is refused", !!(await as(A, "insert into credit_card_payments (user_id, amount, currency) values ($1, 0, 'AWG')", [A])).error);
  ok("a payment for someone else is refused", !!(await as(A, "insert into credit_card_payments (user_id, amount, currency) values ($1, 10, 'AWG')", [B])).error);
  eq("each person sees only their own payments", [(await as(A, "select id from credit_card_payments")).rows.length, (await as(B, "select id from credit_card_payments")).rows.length], [2, 0]);

  ok("the automatic payment is recorded once a month", !(await admin("insert into credit_card_payments (user_id, amount, currency, source, auto_month) values ($1, 400, 'AWG', 'auto', '2026-12')", [A]).then(() => ({ error: undefined })).catch((e) => ({ error: String(e) }))).error);
  ok("a second one in the same month is refused", !!(await admin("insert into credit_card_payments (user_id, amount, currency, source, auto_month) values ($1, 400, 'AWG', 'auto', '2026-12')", [A]).then(() => ({ error: undefined })).catch((e) => ({ error: String(e) }))).error);
  ok("manual payments are not limited", !(await as(A, "insert into credit_card_payments (user_id, amount, currency) values ($1, 10, 'AWG')", [A])).error);

  ok("settings: own row", !(await as(A, "insert into credit_card_settings (user_id, auto_amount, auto_currency, auto_day) values ($1, 400, 'AWG', 28)", [A])).error);
  ok("settings: a day over 31 is refused", !!(await as(A, "update credit_card_settings set auto_day = 40 where user_id = $1", [A])).error);
  eq("settings: nobody else sees them", (await as(B, "select * from credit_card_settings")).rows.length, 0);
  eq("tracking starts last month by default", (await admin("select (tracking_from = (date_trunc('month', current_date) - interval '1 month')::date) as ok from credit_card_settings"))[0].ok, true);
  await admin("delete from auth.users where id = $1", [A]);
  eq("deleting a person removes their card data", Number((await admin("select count(*)::int as n from credit_card_payments"))[0].n), 0);

  console.log(fail ? `${fail} FAILED` : "credit-card-db: all checks passed");
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
