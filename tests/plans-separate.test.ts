// Pro and Business Pro are separate products: personal screens never read the business plan, and business screens never read personal Pro.
// The Plans page (src/components/plans) is the one screen that shows both side by side, so it may read the business plans.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

let fail = 0;
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : []; });
const files = walk("src");
const BUSINESS = /leave_owner_plans|leave_business_plans|leave\/business-plans|leave_my_plan/;
const PERSONAL = /user_plans|hasPro\b|isProActive|useProOn|use-pro/;
const allowedBusiness = (p: string) => /src\/(components\/plans|components\/leave|lib\/leave|app\/\(dashboard\)\/business|app\/api\/leave|app\/api\/admin\/(business-plans|payments|pro-overview|plans|plan-rules)|components\/admin\/pro-parts\/BusinessPlansPart|app\/\(dashboard\)\/admin\/pro\/business|components\/admin\/PaymentsToCheck|app\/api\/pro\/bitcoin|components\/pro\/BitcoinPay)/.test(p);
for (const f of files) {
  const s = readFileSync(f, "utf8");
  if (BUSINESS.test(s) && !allowedBusiness(f)) { fail++; console.error(`FAIL ${f} reads the Business Pro plan outside the business screens`); }
  if (/src\/(components\/leave|lib\/leave|app\/\(dashboard\)\/business|app\/api\/leave)/.test(f) && PERSONAL.test(s)) { fail++; console.error(`FAIL ${f} reads personal Pro inside the business screens`); }
}
// the database functions for leave never look at the personal plan
for (const n of [1, 2, 3, 4, 5, 6]) if (/user_plans/.test(readFileSync(`supabase/migration_leave_${n}.sql`, "utf8"))) { fail++; console.error(`FAIL migration_leave_${n} reads user_plans`); }
if (fail) { console.error(`${fail} failed`); process.exit(1); }
console.log("plans separate ok");
