import { autoPayDate, autoPayDueNow, autoPayText, dueBills, isScheduled, scheduledBills, type BillRow } from "../src/lib/personal/utilities";
import { payScheduledBills, scheduleForNewBill } from "../src/lib/bill-autopay";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};
const bill = (o: Partial<BillRow>): BillRow => ({ id: "b", kind: "trash", bill_month: "2026-12-01", amount: 25, currency: "AWG", paid_on: null, ...o });

eq([autoPayDate("2026-12-01", 30), autoPayDate("2026-12-31", 30), autoPayDate("2026-12-30", 30)], ["2026-12-30", "2027-01-30", "2026-12-30"], "first day N on or after the bill date");
eq([autoPayDate("2027-02-10", 30), autoPayDate("2028-02-10", 31), autoPayDate("2027-03-01", 31)], ["2027-02-28", "2028-02-29", "2027-03-31"], "short months use the last day");

const rows = [bill({ id: "a", auto_pay_on: "2026-12-30" }), bill({ id: "b", kind: "water" }), bill({ id: "c", auto_pay_on: "2026-12-05", amount: 0 })];
eq(dueBills(rows).map((r) => r.id), ["b", "c"], "scheduled bills are not due or late");
eq(scheduledBills(rows).map((r) => r.id), ["a"], "scheduled bills listed on their own");
eq(isScheduled(rows[2]), false, "a bill with no amount is not scheduled");
const two = [bill({ id: "a", auto_pay_on: "2026-12-30" }), bill({ id: "b", auto_pay_on: "2026-12-02" })];
eq([autoPayDueNow(two, "2026-12-02").map((r) => r.id), autoPayDueNow(two, "2026-12-30").map((r) => r.id)], [["b"], ["a", "b"]], "paid when the day has come");
const f = (d: string) => `D${d.slice(8)}`;
eq([autoPayText(bill({ auto_pay_on: "2026-12-30" }), f), autoPayText(bill({ auto_pay_on: "2026-12-30", paid_on: "2026-12-30" }), f), autoPayText(bill({}), f)], ["Pays D30", "Paid D30 automatically", null], "wording");
eq([scheduleForNewBill(null, { bill_month: "2026-12-01" }, "2026-12-02"), scheduleForNewBill(30, { bill_month: "2026-12-01" }, "2026-12-02"), scheduleForNewBill(30, { bill_month: "2026-12-01" }, "2026-12-31"), scheduleForNewBill(5, { bill_month: "2026-12-01", due_date: "2027-01-02" }, "2026-12-02")], [null, "2026-12-30", "2027-01-30", "2027-01-05"], "new bill gets the saved day");

(async () => {
  const updates: { id: string; paid_on: string }[] = [];
  const data = [{ id: "a", auto_pay_on: "2026-12-02", amount: 25 }, { id: "z", auto_pay_on: "2026-12-01", amount: 0 }];
  const q: Record<string, unknown> = { select: () => q, is: () => q, not: () => q, lte: () => q, limit: () => Promise.resolve({ data, error: null }) };
  const db = { from: () => ({ ...q, update: (v: { paid_on: string }) => ({ eq: (_c: string, id: string) => ({ is: () => { updates.push({ id, paid_on: v.paid_on }); return Promise.resolve({ error: null }); } }) }) }) };
  eq(await payScheduledBills(db as never, "2026-12-02"), 1, "job pays one bill");
  eq(updates, [{ id: "a", paid_on: "2026-12-02" }], "paid on its scheduled day");
  const bad: Record<string, unknown> = { select: () => bad, is: () => bad, not: () => bad, lte: () => bad, limit: () => Promise.resolve({ data: null, error: { message: "column does not exist" } }) };
  eq(await payScheduledBills({ from: () => bad } as never, "2026-12-02"), 0, "nothing before the column exists");
  if (failed) { console.error(`${failed} failed`); process.exit(1); }
})();
