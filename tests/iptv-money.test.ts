import { DEFAULT_RATE, earnings, feeAwg, latestByClient, pendingAmount, pendingToNudge, profitOf, validatePayment, type IptvPayment } from "../src/lib/iptv-money";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};
const pay = (o: Partial<IptvPayment>): IptvPayment => ({ id: "p", client_id: "c1", period_start: "2026-01-12", period_end: "2027-01-12", price_awg: 150, fee_usd: 60, rate: 1.79, status: "paid", paid_amount_awg: 150, paid_on: "2026-12-02", ...o });

eq(feeAwg(pay({})), 107.4, "USD fee converted at the saved rate");
eq(feeAwg(pay({ rate: null })), 107.4, "no saved rate uses the 1.79 peg");
eq(feeAwg(pay({ fee_usd: null })), null, "no fee, no conversion");
eq(DEFAULT_RATE, 1.79, "the peg");
eq(profitOf(pay({})), 42.6, "profit = paid - fee in AWG");
eq(profitOf(pay({ status: "pending", paid_amount_awg: null })), null, "pending has no profit");
eq(profitOf(pay({ paid_amount_awg: null })), null, "paid without an amount is left out");
eq(profitOf(pay({ fee_usd: null })), 150, "no fee entered: all of it is profit");
eq(profitOf(pay({ rate: 1.8, paid_amount_awg: 200 })), 92, "the rate saved with the payment decides, not today's");
eq(pendingAmount(pay({ status: "pending", paid_amount_awg: 50 })), 100, "pending amount is what is left of the price");
eq(pendingAmount(pay({})), 0, "paid has nothing pending");

const rows = [
  pay({ id: "a", paid_on: "2026-12-02" }),
  pay({ id: "b", paid_on: "2026-12-20", paid_amount_awg: 200, fee_usd: 60, rate: 1.79 }),
  pay({ id: "c", paid_on: "2026-11-05", client_id: "c2" }),
  pay({ id: "d", status: "pending", paid_amount_awg: null, paid_on: null, client_id: "c3" }),
  pay({ id: "e", paid_amount_awg: null, price_awg: null, fee_usd: null, paid_on: "2026-01-12", client_id: "c4" }),
];
const m = earnings(rows, "month");
eq(m.rows.map((r) => [r.key, r.profit, r.count]), [["2026-12", 135.2, 2], ["2026-11", 42.6, 1]], "profit by month, unknown amounts left out");
eq([m.total.collected, m.total.fees, m.total.profit], [500, 322.2, 177.8], "totals");
eq([m.pendingCount, m.pendingAmount], [1, 150], "pending is counted apart");
eq(earnings(rows, "year").rows.map((r) => [r.key, r.profit]), [["2026", 177.8]], "profit by year");
eq(earnings([], "month").rows, [], "nothing yet");

eq([...latestByClient([pay({ id: "old", period_start: "2025-01-01", status: "paid" }), pay({ id: "new", period_start: "2026-01-01", status: "pending" })]).values()].map((p) => p.id), ["new"], "latest period per subscription");
eq(pendingToNudge([{ id: "1", status: "pending", nudged_on: null }, { id: "2", status: "pending", nudged_on: "2026-12-01" }, { id: "3", status: "pending", nudged_on: "2026-11-25" }, { id: "4", status: "paid", nudged_on: null }], "2026-12-02"), ["1", "3"], "pending payments are reminded at most weekly");

const v = validatePayment({ price: "150", fee: "60", rate: "1.79", status: "paid", paidAmount: "", paidOn: "" }, "2026-12-02");
eq(v.ok && [v.value.paid_amount_awg, v.value.paid_on, v.value.status], [150, "2026-12-02", "paid"], "paid fills the amount and date");
const p2 = validatePayment({ price: "150", fee: "60", rate: "1.79", status: "pending", paidAmount: "", paidOn: "2026-12-01" }, "2026-12-02");
eq(p2.ok && [p2.value.paid_amount_awg, p2.value.paid_on], [null, null], "pending has no paid date");
eq(validatePayment({ price: "abc", fee: "", rate: "1.79", status: "pending", paidAmount: "", paidOn: "" }, "2026-12-02").ok, false, "bad price refused");
eq(validatePayment({ price: "1", fee: "1", rate: "0", status: "pending", paidAmount: "", paidOn: "" }, "2026-12-02").ok, false, "zero rate refused");
eq(validatePayment({ price: "1", fee: "", rate: "1.79", status: "paid", paidAmount: "", paidOn: "2027-01-01" }, "2026-12-02").ok, false, "future paid date refused");
const c = validatePayment({ price: "150,50", fee: "", rate: "", status: "pending", paidAmount: "", paidOn: "" }, "2026-12-02");
eq(c.ok && [c.value.price_awg, c.value.fee_usd], [150.5, null], "a comma works as the decimal point");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
