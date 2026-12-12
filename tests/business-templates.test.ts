import { LEAVE_ONLY, TEMPLATES, seedFields, seedRows, templateOf, type SeedDb } from "../src/lib/jobs/templates";
import { TRADES } from "../src/lib/jobs/trades";

let fail = 0;
const ok = (m: string, c: unknown) => { if (!c) { fail++; console.error(`FAIL ${m}`); } };
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

ok("every trade has a template", TEMPLATES.length === TRADES.length && TRADES.every((t) => templateOf(t.id)));
ok("leave and schedule only has no template", templateOf(LEAVE_ONLY) === null && templateOf(null) === null);
ok("a template lists what it installs", templateOf("pool")!.lines.length === 4 && templateOf("pool")!.lines[0].includes("pool service"));
const rows = seedRows("org1", "pool");
ok("pool starts with its readings form", rows.length > 4 && rows.some((r) => r.label.startsWith("Free chlorine")) && rows.every((r, i) => r.sort === i + 1 && r.org_id === "org1"));
ok("the water readings are required", rows.find((r) => r.label.startsWith("pH"))!.required === true);

function fakeDb(existing: number) {
  const inserted: unknown[][] = [];
  const db: SeedDb = { from: () => ({ select: () => ({ eq: async () => ({ count: existing, error: null }) }), insert: async (r) => { inserted.push(r); return { error: null }; } }) };
  return { db, inserted };
}
(async () => {
  const a = fakeDb(0);
  eq("seeds the form once on a business with none", await seedFields(a.db, "o", "ac"), seedRows("o", "ac").length);
  eq("the rows were saved", a.inserted.length, 1);
  const b = fakeDb(3);
  eq("leaves an existing form alone", [await seedFields(b.db, "o", "ac"), b.inserted.length], [0, 0]);
  const c = fakeDb(0);
  eq("no kind of work adds nothing", [await seedFields(c.db, "o", null), c.inserted.length], [0, 0]);
  if (fail) process.exit(1);
  console.log("business templates ok");
})();
