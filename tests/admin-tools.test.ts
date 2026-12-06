import { readFileSync } from "node:fs";
import { BRANDING_TOOLS, CATEGORY_TOOLS, CURRENCY_TOOLS, LEAVE_TOOLS, PRO_TOOLS, SUPERMARKET_TOOLS, TELEGRAM_TOOLS, USER_TOOLS } from "../src/lib/admin-tools";

let failed = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const count = (src: string, re: RegExp) => (src.match(re) ?? []).length;
const page = (n: string) => read(`app/(dashboard)/admin/${n}/page.tsx`);

// A page that gains a section must be added to the registry, or the card's number is wrong.
eq(count(page("branding"), /<AccordionSection\b/g), BRANDING_TOOLS.length, "branding sections = registry");
eq(count(page("currencies"), /<AccordionSection\b/g), CURRENCY_TOOLS.length, "currency sections = registry");
eq(count(page("categories"), /<AccordionSection\b/g), CATEGORY_TOOLS.length, "category sections = registry");
eq(count(page("telegram"), /<AccordionSection\b/g), TELEGRAM_TOOLS.length, "telegram sections = registry");
eq(count(read("app/(dashboard)/admin/pro/ProRail.tsx"), /\{ href: "\/admin\/pro["\/]/g), PRO_TOOLS.length, "pro parts = registry");
eq(count(page("users"), /\{ id: "(users|roles)", label:/g), USER_TOOLS.length, "user tabs = registry");

// The leave page shows one panel per registry entry, and the supermarkets hub one card per entry.
const leave = read("components/admin/AdminLeave.tsx");
for (const t of LEAVE_TOOLS) eq(leave.includes(`${t.id}: (`), true, `leave page has a panel for ${t.id}`);
eq(new Set(LEAVE_TOOLS.map((t) => t.id)).size, LEAVE_TOOLS.length, "leave tool ids are unique");
eq(SUPERMARKET_TOOLS.length > 0, true, "directory tools listed");

// Every card on the hub takes its number from a registry, never a typed number.
const hub = page("settings");
eq(/tools: \d/.test(hub), false, "no typed tool counts on the hub");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("admin tools ok");
