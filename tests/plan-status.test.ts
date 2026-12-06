import assert from "node:assert/strict";
import { planStatus, type PlanStatusInput } from "../src/lib/plan-status";

const base: PlanStatusInput = { admin: false, today: "2026-12-06", pro: null, business: { name: null, ends_on: null, running: false }, spouse: false, keeps: false, rules: { split_from: null, grandfather: "plan_ends", grandfather_until: null }, proPrice: "$11 a month" };

assert.equal(planStatus(base).title, "Free");
assert.equal(planStatus({ ...base, admin: true }).title, "Admin");
assert.equal(planStatus({ ...base, spouse: true }).title, "Pro, through your household");

const pro = planStatus({ ...base, pro: { period: "monthly", ends_on: "2026-12-17" } });
assert.equal(pro.title, "Pro, monthly");
assert.match(pro.lines[0], /Until 2026-12-17, 11 days left/);
assert.equal(pro.change, null, "nothing changes until the admin sets a day");

const trial = planStatus({ ...base, pro: { period: "trial", ends_on: "2026-12-16" } });
assert.match(trial.lines[1], /\$11 a month/);
assert.equal(planStatus({ ...base, pro: { period: "gift", ends_on: null } }).lines[1], "You pay nothing.");

const soon = planStatus({ ...base, pro: { period: "yearly", ends_on: "2027-06-01" }, rules: { split_from: "2027-02-01", grandfather: "plan_ends", grandfather_until: null } });
assert.match(soon.change!, /From 2027-02-01.*keep them until 2027-06-01/);
const fixed = planStatus({ ...base, pro: { period: "yearly", ends_on: "2027-06-01" }, rules: { split_from: "2027-02-01", grandfather: "fixed_date", grandfather_until: "2027-03-31" } });
assert.match(fixed.change!, /until 2027-03-31/);
const noEnd = planStatus({ ...base, pro: { period: "gift", ends_on: null }, rules: { split_from: "2027-02-01", grandfather: "plan_ends", grandfather_until: null } });
assert.match(noEnd.change!, /for as long as your Pro runs/);
const after = planStatus({ ...base, pro: { period: "monthly", ends_on: "2027-06-01" }, keeps: false, rules: { split_from: "2026-12-01", grandfather: "plan_ends", grandfather_until: null } });
assert.match(after.change!, /need the Business plan\. Your personal/);
const kept = planStatus({ ...base, pro: { period: "monthly", ends_on: "2027-06-01" }, keeps: true, rules: { split_from: "2026-12-01", grandfather: "plan_ends", grandfather_until: null } });
assert.match(kept.change!, /You keep them until 2027-06-01/);

const biz = planStatus({ ...base, business: { name: "Team", ends_on: "2027-01-01", running: true }, pro: { period: "monthly", ends_on: "2026-12-17" } });
assert.equal(biz.title, "Business, Team");
assert.equal(biz.change, null);
console.log("plan status ok");
