import { dueGroup, duePayments, dueTotals, dueWords } from "../src/lib/personal/due-payments";
import type { FixedCost } from "../src/lib/personal/fixed-costs";
import type { BillRow } from "../src/lib/personal/utilities";
import type { Sub } from "../src/lib/subscriptions";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};

const today = "2026-11-29";
const bill = (o: Partial<BillRow>): BillRow => ({ id: "b1", kind: "electricity", provider: "Elmar", bill_month: "2026-10-01", amount: 95, currency: "AWG", due_date: "2026-11-25", paid_on: null, ...o });
const cost = (o: Partial<FixedCost>): FixedCost => ({ kind: "mortgage", schedule: "monthly", amount: 1450, amount2: null, currency: "AWG", day: 1, due_month: null, due_month2: null, start_month: null, end_month: null, active: true, ...o });
const sub = (o: Partial<Sub>): Sub => ({ id: "s1", name: "Netflix", price: 15.99, currency: "USD", cycle: "monthly", next_payment: "2026-12-03", category: null, status: "active", trial_ends: null, split_count: 1, remind_days: 3, cancel_url: null, notes: null, price_history: [], ...o });

const items = duePayments({
  today,
  bills: [bill({}), bill({ id: "b2", kind: "water", provider: null, due_date: "2027-01-20" }), bill({ id: "b3", paid_on: "2026-11-20" }), bill({ id: "b4", due_date: null })],
  costs: [cost({}), cost({ kind: "car_loan", day: 5, amount: 420 }), cost({ kind: "car_insurance", schedule: "yearly", due_month: 4, day: 13, amount: 268.54, label: "A-35400" }), cost({ kind: "license_plate", schedule: "yearly", due_month: 12, day: 14, amount: 90 }), cost({ kind: "credit_card", schedule: "statement", amount: 0 }), cost({ kind: "home_insurance", active: false })],
  subs: [sub({}), sub({ id: "s2", name: "Gone", status: "cancelled" }), sub({ id: "s3", name: "Far", next_payment: "2027-03-01" })],
});
eq(items.map((i) => [i.title, i.date]), [["Elmar", "2026-11-25"], ["Home mortgage", "2026-12-01"], ["Netflix", "2026-12-03"], ["Car loan", "2026-12-05"], ["License plate", "2026-12-14"]], "late first, then by date; paid, no-date, far, cancelled, inactive and statement ones are left out");
eq(items.map((i) => i.days), [-4, 2, 4, 6, 15], "days from today");
eq(items.find((i) => i.title === "Netflix")?.amount, 15.99, "a subscription shows your share");
eq(items.filter((i) => i.bill).length, 1, "only utility bills can be marked paid here");
eq(items.some((i) => i.title.includes("Car insurance")), false, "an insurance due in April is not in the next 30 days");

const inWindow = duePayments({ today: "2027-03-20", bills: [], subs: [], costs: [cost({ kind: "car_insurance", schedule: "yearly", due_month: 4, day: 13, amount: 268.54, label: "A-35400" })] });
eq(inWindow.map((i) => [i.title, i.date, i.amount]), [["Car insurance A-35400", "2027-04-13", 268.54]], "the yearly insurance shows a month ahead, named by its plate");

eq(duePayments({ today: "2026-12-30", bills: [], subs: [], costs: [cost({ day: 1 })] }).map((i) => i.date), ["2027-01-01"], "a monthly payment whose day has passed moves to next month");
eq(duePayments({ today: "2026-12-02", bills: [], subs: [], costs: [cost({ day: 1, end_month: "2026-12-01" })] }), [], "a payment that has ended is not listed");
eq(duePayments({ today, bills: [bill({ due_date: "2026-12-29" })], costs: [], subs: [] }).length, 1, "a bill exactly 30 days away is in");
eq(duePayments({ today, bills: [bill({ due_date: "2026-12-30" })], costs: [], subs: [] }).length, 0, "31 days away is out");

const t = dueTotals(items);
eq([t.currency, t.overdue], ["AWG", 95], "totals are in the florin, late ones counted");
eq(t.all, Math.round((95 + 1450 + 15.99 * 1.79 + 420 + 90) * 100) / 100, "dollars are converted at the fixed rate");
eq([dueGroup(-1), dueGroup(0), dueGroup(7), dueGroup(8)], ["overdue", "week", "week", "later"], "groups");
eq([dueWords(-1), dueWords(-4), dueWords(0), dueWords(1), dueWords(6)], ["1 day late", "4 days late", "Today", "Tomorrow", "In 6 days"], "words");
if (failed) { console.log(`${failed} failed`); process.exit(1); }
