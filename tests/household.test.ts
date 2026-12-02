import { balanceLine, budgetShare, counts, filterItems, isSettled, keyOf, orderItems, readState, roomLeft, spending, type HReceipt, type Item, type Member } from "../src/lib/personal/household";

import { pushMessage } from "../src/lib/push-text";
import { DEFAULT_PUSH_PREFS, PUSH_PREF_KEYS } from "../src/lib/push-prefs";

let fail = 0;
function eq(label: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) !== JSON.stringify(want)) { fail++; console.log(`  FAIL ${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
}
const fmt = (n: number) => `AWG ${n}`;

// reading what the database returns
eq("nothing", readState(null).household, null);
eq("junk", readState("x").members, []);
eq("invite only", readState({ household: null, my_invites: [{ id: "i1", from: "Maria" }], can_host: true }).myInvites, [{ id: "i1", from: "Maria" }]);
const st = readState({
  household: { id: "h1", owner_id: "u1", currency: "AWG", split_on: true, split_from: "2026-11-01", active: true },
  me: "u1",
  members: [{ user_id: "u1", role: "owner", name: "Patrick" }, { user_id: "u2", role: "member", name: "Maria" }, { bad: 1 }],
  invites: [{ id: "i9", email: "a@b.co" }],
  settled: ["2026-10-01"],
  can_host: true,
});
eq("members", st.members.map((m) => m.name), ["Patrick", "Maria"]);
eq("split from", st.household?.split_from, "2026-11-01");
eq("room", roomLeft(st), 2);
eq("settled month", isSettled(st, "2026-10-17"), true);
eq("open month", isSettled(st, "2026-11-03"), false);

// the list
const it = (id: string, user_id: string, household_id: string | null, done = false): Item => ({ id, user_id, household_id, name: id, done });
const items = [it("a", "u1", "h1"), it("b", "u1", null), it("c", "u2", "h1", true), it("d", "u1", "h1", true)];
eq("all", filterItems(items, "all", "u1").length, 4);
eq("mine", filterItems(items, "mine", "u1").map((i) => i.id), ["b"]);
eq("shared", filterItems(items, "shared", "u1").map((i) => i.id), ["a", "c", "d"]);
eq("counts", counts(items, "u1"), { all: 4, mine: 1, shared: 3 });
eq("bought last", orderItems(items).map((i) => i.id), ["a", "b", "c", "d"]);
eq("key", keyOf("  Oat   MILK "), "oat milk");

// spending: the example of the mockup, 340 and 240
const members: Member[] = [{ user_id: "u1", role: "owner", name: "Patrick" }, { user_id: "u2", role: "member", name: "Maria" }];
const rc = (id: string, paid_by: string, total: number, currency = "AWG"): HReceipt => ({ id, paid_by, mine: paid_by === "u1", store: "S", purchase_date: "2026-11-05", total, currency });
const sp = spending([rc("1", "u1", 200), rc("2", "u1", 140), rc("3", "u2", 240), rc("4", "u2", 50, "USD")], members, "AWG");
eq("total", sp.total, 580);
eq("paid", sp.people.map((p) => p.paid), [340, 240]);
eq("share", sp.people[0].share, 290);
eq("nets", sp.people.map((p) => p.net), [50, -50]);
eq("other currency left out", sp.left.length, 1);
eq("balance for the one owed", balanceLine(sp, "u1", fmt), { text: "To receive from Maria: AWG 50", tone: "owed" });
eq("balance for the one with a share to send", balanceLine(sp, "u2", fmt), { text: "Your share to send to Patrick: AWG 50", tone: "owe" });
eq("budget share", budgetShare(sp, "u1"), 290);
const even = spending([rc("1", "u1", 100), rc("2", "u2", 100)], members, "AWG");
eq("even means nothing owed", balanceLine(even, "u1", fmt), null);
eq("no receipts", spending([], members, "AWG").total, 0);
const three: Member[] = [...members, { user_id: "u3", role: "member", name: "Eli" }];
const t3 = spending([rc("1", "u1", 90)], three, "AWG");
eq("three people share 30 each", t3.people.map((p) => p.share), [30, 30, 30]);
eq("owed by the others", balanceLine(t3, "u1", fmt), { text: "To receive from the others: AWG 60", tone: "owed" });
eq("odd cents", spending([rc("1", "u1", 10)], three, "AWG").people[0].share, 3.33);

// the message: who added, never what
eq("message names who", pushMessage("householdList", { item: "Maria" }, "details", "2026-11-28").body, "Maria added to the shared list.");
eq("message without a name", /shared list/.test(String(pushMessage("householdList", {}, "details", "2026-11-28").body)), true);
eq("no amount in the message", /\d/.test(String(pushMessage("householdList", { item: "Maria" }, "details", "2026-11-28").body)), false);
eq("switch exists", (PUSH_PREF_KEYS as readonly string[]).includes("householdList"), true);
eq("on by default", DEFAULT_PUSH_PREFS.householdList, true);

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("household: ok");
