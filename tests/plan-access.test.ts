import assert from "node:assert/strict";
import { DEFAULT_LIMITS, featureLocked, gateTier, papersStatus, projectsStatus, readLimits, readPlanRules, type Limits } from "../src/lib/limits";
import { NO_EXTRAS, hasProAny, readExtras, resolveWho, splitStarted } from "../src/lib/plan-access";

const TODAY = "2026-12-10";
const before = { split_from: null as string | null };
const started = { split_from: "2026-12-01" };
const future = { split_from: "2027-03-01" };
const free = { ownPro: false, admin: false };
const pro = { ownPro: true, admin: false };

// reading what the database says
assert.deepEqual(readExtras(null), NO_EXTRAS);
assert.deepEqual(readExtras("x"), NO_EXTRAS);
assert.deepEqual(readExtras({ business: true, spouse_pro: 1 }), { business: true, grandfathered: false, spouse_pro: false }, "only true counts");

// before the split nothing changes: Pro has the business features, Free does not
assert.equal(resolveWho(pro, NO_EXTRAS, before, TODAY).biz, true);
assert.equal(resolveWho(pro, NO_EXTRAS, future, TODAY).biz, true, "a split in the future has not started");
assert.equal(resolveWho(free, NO_EXTRAS, before, TODAY).biz, false);
assert.ok(splitStarted(started, TODAY) && !splitStarted(future, TODAY) && !splitStarted(before, TODAY));
assert.ok(splitStarted({ split_from: TODAY }, TODAY), "the start day counts");

// after it: Business people and people who keep their features have them, other Pro people do not
assert.equal(resolveWho(pro, NO_EXTRAS, started, TODAY).biz, false, "a new Pro person after the split");
assert.equal(resolveWho(pro, { ...NO_EXTRAS, grandfathered: true }, started, TODAY).biz, true, "a current Pro person keeps them");
assert.equal(resolveWho(free, { ...NO_EXTRAS, grandfathered: true }, started, TODAY).biz, false, "keeping needs Pro still running");
assert.equal(resolveWho(free, { ...NO_EXTRAS, business: true }, started, TODAY).biz, true);
assert.equal(resolveWho(free, { ...NO_EXTRAS, spouse_pro: true }, started, TODAY).biz, false, "a spouse gets Pro, not the business features");
assert.equal(resolveWho(free, { ...NO_EXTRAS, spouse_pro: true }, before, TODAY).biz, true, "before the split Pro still includes them");

// Business includes Pro for the owner; the spouse gets Pro
assert.equal(resolveWho(free, { ...NO_EXTRAS, business: true }, started, TODAY).pro, true);
assert.equal(resolveWho(free, { ...NO_EXTRAS, spouse_pro: true }, started, TODAY).pro, true);
assert.equal(hasProAny(false, NO_EXTRAS), false);
assert.deepEqual(resolveWho({ ownPro: false, admin: true }, NO_EXTRAS, started, TODAY), { pro: true, admin: true, business: true, biz: true });

// the gates follow it
const L = DEFAULT_LIMITS;
const on = { ...L, starts: { ...L.starts, trip_reports: "2026-01-01" as string | null, household: "2026-01-01" as string | null } };
const afterWho = (b: Partial<typeof pro>, e = NO_EXTRAS) => resolveWho({ ...pro, ...b }, e, started, TODAY);
assert.equal(gateTier(on, "trip_reports"), "business");
assert.equal(gateTier(on, "household"), "pro");
assert.equal(featureLocked(on, afterWho({}), "trip_reports", TODAY), true, "trip reports now need Business");
assert.equal(featureLocked(on, afterWho({}, { ...NO_EXTRAS, grandfathered: true }), "trip_reports", TODAY), false);
assert.equal(featureLocked(on, afterWho({ ownPro: false }, { ...NO_EXTRAS, business: true }), "trip_reports", TODAY), false);
assert.equal(featureLocked(on, afterWho({}), "household", TODAY), false, "personal Pro features stay with Pro");
assert.equal(featureLocked(on, afterWho({ ownPro: false }), "household", TODAY), true);
assert.equal(featureLocked(on, resolveWho(pro, NO_EXTRAS, before, TODAY), "trip_reports", TODAY), false, "nothing moved before the split");
assert.equal(featureLocked({ ...on, starts: { ...on.starts, trip_reports: null } }, afterWho({}), "trip_reports", TODAY), false, "no start day for the limit: nothing is locked");
assert.equal(featureLocked(on, { pro: true, admin: false }, "trip_reports", TODAY), false, "a Who without the new fields behaves as before");

// an admin switch moves a gate
const moved = { ...on, plan: { ...on.plan, tiers: { trip_reports: "pro" as const } } };
assert.equal(gateTier(moved, "trip_reports"), "pro");
assert.equal(featureLocked(moved, afterWho({}), "trip_reports", TODAY), false, "moved down to Pro");
const up = { ...on, plan: { ...on.plan, tiers: { household: "business" as const } } };
assert.equal(featureLocked(up, afterWho({}), "household", TODAY), true, "moved up to Business");

// counts: Business has no project limit, kept Pro has the Pro number, others the Free number
const pOn = { ...L, starts: { ...L.starts, projects: "2026-01-01" as string | null, trip_papers: "2026-01-01" as string | null } };
assert.equal(projectsStatus(pOn, afterWho({ ownPro: false }, { ...NO_EXTRAS, business: true }), 500, TODAY).limit, null);
assert.equal(projectsStatus(pOn, afterWho({}, { ...NO_EXTRAS, grandfathered: true }), 3, TODAY).limit, L.pro_projects);
assert.equal(projectsStatus(pOn, afterWho({}), 3, TODAY).limit, L.free_projects, "a Pro person after the split");
assert.equal(projectsStatus(pOn, resolveWho(pro, NO_EXTRAS, before, TODAY), 3, TODAY).limit, L.pro_projects, "before the split");
assert.equal(papersStatus(pOn, afterWho({}), 1, TODAY).limit, L.pro_trip_papers, "trip papers stay a Pro limit: they are not one of the business features");
assert.equal(papersStatus(pOn, afterWho({ ownPro: false }, { ...NO_EXTRAS, business: true }), 1, TODAY).limit, L.pro_trip_papers);

// reading the saved rules
assert.deepEqual(readPlanRules(null), L.plan);
const r = readPlanRules({ feature_tiers: { trip_reports: "pro", telegram: "bogus", nope: "business" }, split_from: "2027-01-01", grandfather_mode: "fixed_date", grandfather_until: "2027-04-01" });
assert.deepEqual(r, { tiers: { trip_reports: "pro" }, split_from: "2027-01-01", grandfather: "fixed_date", grandfather_until: "2027-04-01" });
assert.deepEqual(readPlanRules({ split_from: "not a day", grandfather_mode: "x" }), { tiers: {}, split_from: null, grandfather: "plan_ends", grandfather_until: null });
assert.equal(readLimits({ split_from: "2027-01-01" }).plan.split_from, "2027-01-01", "the limits row carries the rules");
console.log("plan access ok");

// The split day locks Business features for Pro people even when the Free limit has no start day
{
  const before: Limits = { ...DEFAULT_LIMITS, plan: { ...DEFAULT_LIMITS.plan, split_from: "2027-02-01" } };
  const proWho = { pro: true, admin: false, business: false, biz: false };
  assert.equal(featureLocked(before, proWho, "trip_reports", "2027-01-31"), false, "before the day nothing is locked");
  assert.equal(featureLocked(before, proWho, "trip_reports", "2027-02-01"), true, "from the day a Pro person without the business features is locked");
  assert.equal(featureLocked(before, { ...proWho, biz: true }, "trip_reports", "2027-02-01"), false, "a Pro person who keeps them is not");
  assert.equal(featureLocked(before, { pro: true, admin: false, business: true, biz: true }, "trip_reports", "2027-02-01"), false, "Business is not");
  assert.equal(featureLocked(DEFAULT_LIMITS, proWho, "trip_reports", "2027-02-01"), false, "no split day set: nothing changes");
  // trip papers are a personal Pro limit: they do not move to Business
  const papers = { ...DEFAULT_LIMITS, starts: { ...DEFAULT_LIMITS.starts, trip_papers: "2026-01-01" } };
  assert.equal(papersStatus(papers, proWho, 10, "2027-02-01").limit, papers.pro_trip_papers);
}
