import { allocate, followUpDue, ledgerMonths, monthLine, myTotals, openMonths, readLedger, reminderText, sharedCostText, type Ledger } from "../src/lib/personal/shared-costs";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};

const P = "u1", M = "u2";
const base = (o: Partial<Ledger> = {}): Ledger => ({
  household_id: "h", settled: [], sent: [], payments: [],
  nets: [
    { month: "2026-11-01", user_id: P, currency: "AWG", net: 742.2 }, { month: "2026-11-01", user_id: M, currency: "AWG", net: -742.2 },
    { month: "2026-10-01", user_id: P, currency: "AWG", net: 718.3 }, { month: "2026-10-01", user_id: M, currency: "AWG", net: -718.3 },
    { month: "2026-12-01", user_id: P, currency: "AWG", net: 100 }, { month: "2026-12-01", user_id: M, currency: "AWG", net: -100 },
  ], ...o,
});
const names = { [P]: "Patrick", [M]: "Maria" };
const fmt = (n: number) => `AWG ${n.toFixed(2)}`;

let ms = ledgerMonths(base(), "2026-12-02");
eq(ms.map((m) => [m.month, m.status]), [["2026-12-01", "in_progress"], ["2026-11-01", "waiting"], ["2026-10-01", "waiting"]], "closed months wait, the running month is in progress");
eq(openMonths(ms).map((m) => m.month), ["2026-10-01", "2026-11-01"], "open months, oldest first");
eq(myTotals(ms, P), { AWG: 1460.5 }, "what I am to receive over the open months");
eq(myTotals(ms, M), { AWG: -1460.5 }, "what my partner has to send");

// a partial payment
const pay = (month: string, amount: number) => ({ id: `p${month}${amount}`, month, currency: "AWG", from_user: M, to_user: P, amount, paid_on: "2026-12-03" });
ms = ledgerMonths(base({ payments: [pay("2026-10-01", 300)] }), "2026-12-02");
const oct = ms.find((m) => m.month === "2026-10-01")!;
eq([oct.status, oct.received, oct.left], ["part", 300, 418.3], "partly received shows what is left");
// paid in full
ms = ledgerMonths(base({ payments: [pay("2026-10-01", 718.3)] }), "2026-12-02");
eq(ms.find((m) => m.month === "2026-10-01")!.status, "received", "a full payment closes the month");
eq(myTotals(ms, P), { AWG: 742.2 }, "the closed month leaves the total");
// settled earlier
ms = ledgerMonths(base({ settled: ["2026-11-01"] }), "2026-12-02");
eq(ms.find((m) => m.month === "2026-11-01")!.status, "received", "a settled month counts as received");

// the sent mark does not close a month
ms = ledgerMonths(base({ sent: [{ month: "2026-11-01", currency: "AWG", user_id: M }] }), "2026-12-02");
eq([ms.find((m) => m.month === "2026-11-01")!.status, ms.find((m) => m.month === "2026-11-01")!.sent], ["waiting", [M]], "mark as sent keeps the month open");

// two currencies are separate lines
ms = ledgerMonths(base({ nets: [...base().nets, { month: "2026-11-01", user_id: P, currency: "USD", net: 50 }, { month: "2026-11-01", user_id: M, currency: "USD", net: -50 }] }), "2026-12-02");
eq(ms.filter((m) => m.month === "2026-11-01").map((m) => m.currency), ["AWG", "USD"], "each currency is its own line");

// allocation, oldest first
eq(allocate(1000, [{ month: "2026-10-01", currency: "AWG", due: 718.3 }, { month: "2026-11-01", currency: "AWG", due: 742.2 }]), [{ month: "2026-10-01", currency: "AWG", amount: 718.3 }, { month: "2026-11-01", currency: "AWG", amount: 281.7 }], "a payment fills the oldest month first");
eq(allocate(50, [{ month: "2026-10-01", currency: "AWG", due: 20 }]), [{ month: "2026-10-01", currency: "AWG", amount: 50 }], "extra lands on the last month");
eq(allocate(0, [{ month: "2026-10-01", currency: "AWG", due: 20 }]), [], "nothing to allocate");

// wording: neutral
const nov = ledgerMonths(base(), "2026-12-02").find((m) => m.month === "2026-11-01")!;
eq(monthLine(nov, P, names, fmt), "To receive from Maria: AWG 742.20", "line for the person to receive");
eq(monthLine(nov, M, names, fmt), "Your share for November: AWG 742.20", "line for the person to send");
const texts = (["ready", "nudge", "sent", "received", "remind"] as const).map((type) => sharedCostText({ type, month: "2026-11-01", name: "Patrick" }));
eq(texts.some((t) => /owe|debt|overdue|late|\d/.test(t)), false, "no debt wording and no amount in any phone message");
eq(texts[0], "November's shared costs are ready. Your share is in the app.", "ready message");
eq(reminderText("2026-11-01", "AWG 742.20", "Patrick").title, "Send Patrick your November share", "reminder title");
eq(/owe|debt/i.test(reminderText("2026-11-01", "AWG 742.20", "Patrick").notes), false, "reminder notes are neutral");

// follow-ups
eq([followUpDue("2026-12-01", "2026-12-07", "weekly"), followUpDue("2026-12-01", "2026-12-08", "weekly"), followUpDue("2026-12-01", "2026-12-08", "biweekly"), followUpDue("2026-12-01", "2026-12-15", "biweekly"), followUpDue("2026-12-01", "2027-01-30", "never"), followUpDue(null, "2026-12-08", "weekly")], [false, true, false, true, false, false], "follow-up cadence");

// reading what the database returns
eq(readLedger(null), null, "no ledger");
eq(readLedger({ household_id: "h", nets: [{ month: "2026-11-01", user_id: P, currency: "AWG", net: "5" }, { bad: 1 }], payments: [], sent: [], settled: ["2026-10-17"] })?.settled, ["2026-10-01"], "settled months are normalised");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
