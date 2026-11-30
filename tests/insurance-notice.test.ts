import { insuranceCostPatch, isInsuranceSender, pickInsuranceSlot, premiumAmount, sanitizeInsuranceNotice } from "../src/lib/personal/insurance-notice";
import { handleInbound } from "../src/lib/bill-email-inbound";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};

// the Boogaard nota: due 13-04-2026, booked premium AFL 268,54, plate A-35400
const raw = { is_premium_notice: true, due_date: "13-04-2026", amount: "268,54", currency: "AFL", plate: "A-35400", policy: "02716771", insurer: "Fatum General Insurance Aruba N.V.", vehicle: "Chevrolet Chevy p/up 2 drs Pick-up" };
const n = sanitizeInsuranceNotice(raw)!;
eq([n.due_date, n.amount, n.currency, n.plate], ["2026-04-13", 268.54, "AWG", "A-35400"], "the nota is read: date, amount, florin, plate");
eq(insuranceCostPatch(n), { schedule: "yearly", amount: 268.54, currency: "AWG", due_month: 4, day: 13, active: true }, "a yearly cost on 13 April");
eq(sanitizeInsuranceNotice({ ...raw, is_premium_notice: false }), null, "not a premium notice is ignored");
eq(sanitizeInsuranceNotice({ ...raw, due_date: "31-02-2026" }), null, "an impossible date is ignored");
eq(sanitizeInsuranceNotice({ ...raw, amount: null }), null, "no amount is ignored");
eq(sanitizeInsuranceNotice({ ...raw, currency: "USD" })!.currency, "USD", "dollars stay dollars");
eq(insuranceCostPatch(sanitizeInsuranceNotice({ ...raw, due_date: "2026-01-31" })!).day, 28, "day 31 is kept within 28 like the Fixed costs page");
eq([premiumAmount("1.268,54"), premiumAmount("AFL 268.54"), premiumAmount("268,54"), premiumAmount(268.5), premiumAmount("0"), premiumAmount("x")], [1268.54, 268.54, 268.54, 268.5, null, null], "amounts in any style");

eq(pickInsuranceSlot([], "A-35400"), { kind: "car_insurance", setLabel: true }, "no insurance yet: the first one, named by its plate");
eq(pickInsuranceSlot([{ kind: "car_insurance", label: null }], "A-35400"), { kind: "car_insurance", setLabel: true }, "the one unnamed insurance gets the plate");
eq(pickInsuranceSlot([{ kind: "car_insurance", label: "P-1" }, { kind: "car_insurance_2", label: "A 35400" }], "A-35400"), { kind: "car_insurance_2", setLabel: false }, "the same plate wins, however it is typed");
eq(pickInsuranceSlot([{ kind: "car_insurance", label: "P-1" }], "A-35400"), { kind: "car_insurance_2", setLabel: true }, "a new plate takes the next free slot");
eq(pickInsuranceSlot([{ kind: "car_insurance", label: "P-1" }, { kind: "car_insurance_2", label: "P-2" }, { kind: "car_insurance_3", label: "P-3" }], "A-35400"), null, "three other cars: left for the person");
eq(pickInsuranceSlot([{ kind: "car_insurance", label: "P-1" }, { kind: "car_insurance_2", label: "P-2" }], null), null, "no plate and several cars: not guessed");

eq([isInsuranceSender("Boogards Insurance", "renewals@boogaard.aw"), isInsuranceSender("Boogaard", "a@boogaard.aw"), isInsuranceSender("Elmar", "noreply@elmar.aw"), isInsuranceSender("Aruba Verzekeringen", "x@y.aw")], [true, true, false, true], "insurance senders are told apart for the label");

// the whole email
type Row = Record<string, unknown>;
function makeDb(seed: Record<string, Row[]>) {
  const t: Record<string, Row[]> = { bill_email_addresses: [], bill_email_senders: [], bill_email_log: [], fixed_costs: [], ...seed };
  const from = (name: string) => {
    const tbl = (t[name] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" = "select"; let patch: Row = {}; let single = false; let head = false;
    const q: Record<string, unknown> = {
      select: (_c?: string, o?: { head?: boolean }) => { head = !!o?.head; return q; },
      insert: (r: Row) => { op = "insert"; patch = r; return q; },
      update: (r: Row) => { op = "update"; patch = r; return q; },
      delete: () => q,
      eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q; },
      gte: () => q, in: () => q, ilike: () => q, order: () => q, range: () => q, limit: () => q,
      maybeSingle: () => { single = true; return q; }, single: () => { single = true; return q; },
      then: (res: (v: unknown) => void) => {
        const hit = tbl.filter((r) => filters.every((f) => f(r)));
        if (op === "insert") { tbl.push(patch); res({ data: single ? { id: "x" } : null, error: null }); return; }
        if (op === "update") { hit.forEach((r) => Object.assign(r, patch)); res({ data: null, error: null }); return; }
        void head;
        res({ data: single ? hit[0] ?? null : hit, count: hit.length, error: null });
      },
    };
    return q;
  };
  return { db: { from } as never, t };
}
const TOKEN = "tok123456789012345";
const seed = (extra: Record<string, Row[]> = {}) => ({ bill_email_addresses: [{ user_id: "u1", token: TOKEN }], bill_email_senders: [{ user_id: "u1", email: "renewals@boogaard.aw" }], ...extra });
const mail = { From: "Boogaard <renewals@boogaard.aw>", To: `bills-${TOKEN}@in.example.com`, Subject: "Nota", Date: "2026-03-05T12:00:00Z", MessageID: "b1", TextBody: "", Attachments: [{ Name: "nota.jpg", ContentType: "image/jpeg", Content: Buffer.from("x").toString("base64"), ContentLength: 1 }] };

(async () => {
  const a = makeDb(seed());
  const r = await handleInbound(a.db, mail, async () => 0, "off", undefined, async () => n);
  eq(r.ok && r.status, "insurance_updated", "the email updates the car insurance");
  eq(a.t.fixed_costs.map((c) => [c.kind, c.amount, c.currency, c.due_month, c.day, c.label, c.schedule]), [["car_insurance", 268.54, "AWG", 4, 13, "A-35400", "yearly"]], "a yearly car insurance of AWG 268.54 due 13 April");
  eq(String(a.t.bill_email_log[0]?.summary).includes("268.54"), true, "the email list shows what was saved");

  const b = makeDb(seed({ fixed_costs: [{ user_id: "u1", kind: "car_insurance", schedule: "yearly", amount: 300, currency: "AWG", due_month: 5, day: 2, label: "A-35400", active: true }] }));
  await handleInbound(b.db, mail, async () => 0, "off", undefined, async () => n);
  eq(b.t.fixed_costs.length === 1 && b.t.fixed_costs[0].amount === 268.54 && b.t.fixed_costs[0].due_month === 4, true, "an existing insurance for that plate is updated, not doubled");

  const c = makeDb(seed());
  const rc = await handleInbound(c.db, mail, async () => 0, "off", undefined, async () => null);
  eq([rc.ok && rc.status, c.t.fixed_costs.length], ["unreadable", 0], "a picture that is not a notice changes nothing");

  const d = makeDb(seed());
  const rd = await handleInbound(d.db, mail, async () => 0, "off", async () => true, async () => n);
  eq([rd.ok && rd.status, d.t.fixed_costs.length], ["needs_pro", 0], "without Pro it waits");

  const e = makeDb(seed({ bill_email_senders: [] }));
  const re = await handleInbound(e.db, mail, async () => 0, "off", undefined, async () => n);
  eq([re.ok && re.status, e.t.fixed_costs.length], ["ignored_sender", 0], "a sender not on your list is ignored");

  if (failed) { console.log(`${failed} failed`); process.exit(1); }
})();
