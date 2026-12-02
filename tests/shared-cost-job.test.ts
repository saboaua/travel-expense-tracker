import { sharedCostJob } from "../src/lib/shared-cost-job";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};

type Row = Record<string, unknown>;
const P = "u1", M = "u2", H = "h1";
const tables: Record<string, Row[]> = {
  households: [{ id: H }], household_members: [{ household_id: H, user_id: P }, { household_id: H, user_id: M }],
  household_payments: [], household_sent: [], household_settlements: [], household_cost_reminders: [], household_cost_prefs: [], reminders: [], profiles: [],
};
// the database's household_cost_nets, for November: Patrick is ahead by 742.20 (a tiny stand-in)
const nets = (month: string) => (month === "2026-11-01" ? [{ user_id: P, currency: "AWG", net: 742.2 }, { user_id: M, currency: "AWG", net: -742.2 }] : []);

function query(name: string) {
  let rows = (tables[name] ??= []);
  let mode: "select" | "update" | "delete" = "select";
  let patch: Row = {};
  let ins: Row | null = null;
  const q: Record<string, unknown> = {
    select: () => q, limit: () => q, order: () => q,
    eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
    is: (c: string, v: unknown) => { rows = rows.filter((r) => (r[c] ?? null) === v); return q; },
    in: (c: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[c])); return q; },
    insert: (r: Row) => { ins = { id: `${name}${tables[name].length + 1}`, ...r }; tables[name].push(ins); return q; },
    update: (p: Row) => { mode = "update"; patch = p; return q; },
    upsert: (r: Row) => {
      const keys = ["household_id", "month", "currency", "user_id"];
      const at = tables[name].findIndex((x) => keys.every((k) => x[k] === r[k]));
      if (at >= 0) tables[name][at] = { ...tables[name][at], ...r }; else tables[name].push(r);
      return q;
    },
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: ins, error: null }),
    then: (res: (v: { data: Row[]; error: null }) => unknown) => { if (mode === "update") rows.forEach((r) => Object.assign(r, patch)); return Promise.resolve({ data: rows, error: null }).then(res); },
  };
  return q;
}
const db = { from: (n: string) => query(n), rpc: (fn: string, a: Record<string, string>) => Promise.resolve({ data: fn === "household_cost_nets" ? nets(a.p_month) : fn === "hh_active" ? true : null, error: null }) };

(async () => {
  // December 2: November is closed and has not been received
  await sharedCostJob(db as never, "2026-12-02");
  eq(tables.reminders.length, 1, "one reminder is added for the person with a share to send");
  eq([tables.reminders[0].user_id, tables.reminders[0].title], [M, "Send your partner your November share"], "it is in their list, with a neutral title");
  eq(/owe|debt/i.test(String(tables.reminders[0].notes)), false, "neutral notes");
  await sharedCostJob(db as never, "2026-12-03");
  eq(tables.reminders.length, 1, "running again does not add a second one");

  // received in full: the reminder is checked off
  tables.household_payments.push({ id: "p1", household_id: H, month: "2026-11-01", currency: "AWG", from_user: M, to_user: P, amount: 742.2, paid_on: "2026-12-04", voided_at: null });
  await sharedCostJob(db as never, "2026-12-05");
  eq(tables.reminders[0].done_at != null, true, "the reminder is checked off once the month is received");

  // turned off in the settings: no reminder
  tables.reminders.length = 0; tables.household_cost_reminders.length = 0; tables.household_payments.length = 0;
  tables.household_cost_prefs.push({ user_id: M, add_to_reminders: false, follow_up: "never" });
  await sharedCostJob(db as never, "2026-12-06");
  eq(tables.reminders.length, 0, "no reminder when the person turned it off");
  if (failed) { console.error(`${failed} failed`); process.exit(1); }
})();
