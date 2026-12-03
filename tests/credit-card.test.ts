import { autoPaymentDue, cardView, inAwg, inUsd, nextAutoPayment, totalBoth, trackingStart, validateAuto, validatePayment, type CardCharge, type CardPayment } from "../src/lib/personal/credit-card";
import { recordAutoCardPayments } from "../src/lib/credit-card-job";
import { validRate } from "../src/lib/usd-rate";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};
const R = 1.79;
const ch = (id: string, date: string, amount: number, currency: "AWG" | "USD" = "AWG", kind: CardCharge["kind"] = "purchase"): CardCharge => ({ id, kind, label: id, date, amount, currency });
const pay = (id: string, paid_on: string, amount: number, currency: "AWG" | "USD" = "AWG"): CardPayment => ({ id, paid_on, amount, currency });

eq([inAwg(10, "USD", R), inAwg(10, "AWG", R), inUsd(179, "AWG", R), inUsd(5, "USD", R)], [17.9, 10, 100, 5], "conversion at the rate");
eq(totalBoth([ch("a", "2026-12-01", 179), ch("b", "2026-12-01", 10, "USD")], R), { awg: 196.9, usd: 110 }, "a mix of AWG and USD, as one total in each currency");
eq(trackingStart(null, "2026-12-03"), "2026-11-01", "tracking starts last month when nothing is saved");
eq(trackingStart("2026-09-17", "2026-12-03"), "2026-09-01", "a saved start month");

// December 3: November charged 1,105, December 1,240. Nothing paid yet.
const charges = [ch("n1", "2026-11-10", 1000), ch("n2", "2026-11-20", 105), ch("d1", "2026-12-01", 1000), ch("d2", "2026-12-02", 140), ch("d3", "2026-12-02", 100 / 1.79 * 1, "USD")];
let v = cardView(charges, [], "2026-11-01", "2026-12-03", R);
eq(v.months.map((m) => [m.month, m.status]), [["2026-12-01", "open"], ["2026-11-01", "open"]], "unpaid months are open, newest first");
eq([v.months[0].charged.awg, v.months[1].charged.awg], [1000 + 140 + 100, 1105], "charged per month in AWG, USD converted at the rate");
eq(v.balance.awg, 2345, "still on the card with nothing paid");

// paying 1,105 clears November (oldest first); December stays open
v = cardView(charges, [pay("p1", "2026-11-28", 1105)], "2026-11-01", "2026-12-03", R);
eq(v.months.map((m) => m.status), ["open", "cleared"], "a payment clears the oldest month first");
eq([v.months[1].covered.awg, v.months[0].left.awg, v.balance.awg], [1105, 1240, 1240], "covered, left and the balance");
// paying in USD counts through the rate
v = cardView([ch("x", "2026-12-01", 179)], [pay("p", "2026-12-02", 100, "USD")], "2026-12-01", "2026-12-03", R);
eq([v.months[0].status, v.balance.awg, v.balance.usd], ["cleared", 0, 0], "a USD payment clears an AWG charge at the rate");
// overpaying never shows a negative balance
v = cardView([ch("x", "2026-12-01", 50)], [pay("p", "2026-12-02", 80)], "2026-12-01", "2026-12-03", R);
eq([v.balance.awg, v.paid.awg], [0, 80], "an overpayment leaves nothing on the card");
// charges and payments before tracking started are ignored; later months are not shown
v = cardView([ch("old", "2026-08-01", 999), ch("ok", "2026-12-01", 10)], [pay("op", "2026-08-05", 999)], "2026-12-01", "2026-12-03", R);
eq([v.charged.awg, v.paid.awg, v.months.length], [10, 0, 1], "only what is inside the tracked months");
eq(cardView([], [], "2026-12-01", "2026-12-03", R).months[0].status, "cleared", "an empty month is cleared");
eq(v.months[0].chargedRaw, { AWG: 10, USD: 0 }, "the raw amounts per currency are kept");

// the rate is what the app uses
eq(cardView([ch("u", "2026-12-01", 10, "USD")], [], "2026-12-01", "2026-12-03", 1.8).balance.awg, 18, "a different rate changes the AWG total");
eq([validRate("1.85"), validRate("0"), validRate("abc"), validRate(5000)], [1.85, 1.79, 1.79, 1.79], "a bad rate falls back to the peg");

// the bank's automatic payment
const auto = { auto_amount: 400, auto_currency: "AWG" as const, auto_day: 28 };
eq(nextAutoPayment(auto, "2026-12-03"), { date: "2026-12-28", amount: 400, currency: "AWG" }, "next payment this month");
eq(nextAutoPayment(auto, "2026-12-29")?.date, "2027-01-28", "next payment next month once the day has passed");
eq(nextAutoPayment({ ...auto, auto_day: 31 }, "2027-02-10")?.date, "2027-02-28", "short months use the last day");
eq(nextAutoPayment({ auto_amount: null, auto_currency: null, auto_day: null }, "2026-12-03"), null, "not set up");
eq([autoPaymentDue(auto, false, "2026-12-27"), autoPaymentDue(auto, false, "2026-12-28"), autoPaymentDue(auto, false, "2026-12-30"), autoPaymentDue(auto, true, "2026-12-30")], [false, true, true, false], "due on the day, and once a month");
eq(autoPaymentDue({ ...auto, auto_day: 31 }, false, "2027-02-28"), true, "the last day of a short month");

// validation
eq(validatePayment({ amount: "400,50", currency: "AWG", paidOn: "", note: " x " }, "2026-12-03"), { ok: true, value: { amount: 400.5, currency: "AWG", paid_on: "2026-12-03", note: "x" } }, "a payment, comma as decimal point");
eq([validatePayment({ amount: "", currency: "AWG", paidOn: "", note: "" }, "2026-12-03").ok, validatePayment({ amount: "5", currency: "AWG", paidOn: "2027-01-01", note: "" }, "2026-12-03").ok, validatePayment({ amount: "-5", currency: "AWG", paidOn: "", note: "" }, "2026-12-03").ok], [false, false, false], "empty, future and negative payments are refused");
eq(validateAuto("", "AWG", "").ok && validateAuto("", "AWG", "").ok, true, "both empty turns it off");
eq([validateAuto("400", "USD", "").ok, validateAuto("400", "USD", "32").ok, validateAuto("0", "USD", "5").ok], [false, false, false], "all of amount, day needed; day 1 to 31");

// the daily job
type Row = Record<string, unknown>;
const payments: Row[] = [];
const settings: Row[] = [{ user_id: "u1", auto_amount: 400, auto_currency: "AWG", auto_day: 28 }, { user_id: "u2", auto_amount: 50, auto_currency: "USD", auto_day: 31 }];
const q = (name: string) => {
  let rows = name === "credit_card_settings" ? settings : payments;
  const o: Record<string, unknown> = {
    select: () => o, not: () => o, limit: () => o,
    eq: (c: string, val: unknown) => { rows = rows.filter((r) => r[c] === val); return o; },
    insert: (r: Row) => { payments.push(r); return Promise.resolve({ error: null }); },
    then: (res: (v: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(res),
  };
  return o;
};
(async () => {
  const db = { from: (n: string) => q(n) };
  eq(await recordAutoCardPayments(db as never, "2026-12-27"), 0, "nothing before the day");
  eq(await recordAutoCardPayments(db as never, "2026-12-28"), 1, "recorded on the day");
  eq([payments[0].user_id, payments[0].paid_on, payments[0].source, payments[0].auto_month], ["u1", "2026-12-28", "auto", "2026-12"], "the payment is dated its day");
  eq(await recordAutoCardPayments(db as never, "2026-12-29"), 0, "only once a month");
  eq(await recordAutoCardPayments(db as never, "2026-12-31"), 1, "the other person's day 31");
  const bad = { from: () => ({ select: () => ({ not: () => ({ limit: () => Promise.resolve({ data: null, error: { message: "relation does not exist" } }) }) }) }) };
  eq(await recordAutoCardPayments(bad as never, "2026-12-31"), 0, "nothing before the tables exist");
  if (failed) { console.error(`${failed} failed`); process.exit(1); }
})();
