import { cronAuthorized } from "../src/lib/cron-auth";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = got === want;
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${got} want ${want}`);
  if (!ok) failed++;
};
const req = (auth?: string) => new Request("https://x.test/api/cron/x", { headers: auth ? { authorization: auth } : {} });

delete process.env.CRON_SECRET;
eq(cronAuthorized(req("Bearer anything")), false, "no secret set: every request is refused");
process.env.CRON_SECRET = "s3cret-value";
eq(cronAuthorized(req("Bearer s3cret-value")), true, "the right secret is accepted");
eq(cronAuthorized(req("Bearer s3cret-valuX")), false, "a wrong secret of the same length is refused");
eq(cronAuthorized(req("Bearer short")), false, "a wrong length is refused");
eq(cronAuthorized(req()), false, "no header is refused");
eq(cronAuthorized(req("s3cret-value")), false, "the Bearer word is required");

delete process.env.REMINDER_PING_SECRET;
eq(cronAuthorized(req("Bearer ping-value"), "REMINDER_PING_SECRET"), false, "ping secret not set: refused");
process.env.REMINDER_PING_SECRET = "ping-value";
eq(cronAuthorized(req("Bearer ping-value"), "REMINDER_PING_SECRET"), true, "the ping secret is accepted for the ping");
eq(cronAuthorized(req("Bearer ping-value")), false, "the ping secret does not open the other jobs");
eq(cronAuthorized(req("Bearer s3cret-value"), "REMINDER_PING_SECRET"), false, "the cron secret is not the ping secret");

// Every scheduled job starts with the secret check: a new one cannot be left open by accident
import { readdirSync, readFileSync, existsSync } from "node:fs";
for (const dir of readdirSync("src/app/api/cron")) {
  const f = `src/app/api/cron/${dir}/route.ts`;
  if (!existsSync(f)) continue;
  const src = readFileSync(f, "utf8");
  eq(/cronGate\(req|cronAuthorized\(req/.test(src), true, `cron job ${dir} checks the secret`);
}

if (failed) { console.log(`${failed} failed`); process.exit(1); }
