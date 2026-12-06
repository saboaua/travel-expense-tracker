import assert from "node:assert/strict";
import { PLAN_FEATURES, givenBy, includes, startsAt, tierOf, withOverrides } from "../src/lib/plan-tiers";

assert.equal(new Set(PLAN_FEATURES.map((f) => f.id)).size, PLAN_FEATURES.length, "feature ids are unique");
assert.ok(startsAt(PLAN_FEATURES, "free").length > 0 && startsAt(PLAN_FEATURES, "pro").length > 0 && startsAt(PLAN_FEATURES, "business").length > 0, "every plan has something of its own");

// higher plans include lower ones
assert.ok(includes("business", "pro") && includes("business", "free") && includes("pro", "free"));
assert.ok(!includes("free", "pro") && !includes("pro", "business"));
assert.equal(givenBy(PLAN_FEATURES, "business").length, PLAN_FEATURES.length, "Business has everything");
assert.ok(givenBy(PLAN_FEATURES, "free").every((f) => f.tier === "free"));

// who is on which plan
assert.equal(tierOf({ pro: false }), "free");
assert.equal(tierOf({ pro: true }), "pro");
assert.equal(tierOf({ pro: false, business: true }), "business", "a paid business is Business even without Pro");
assert.equal(tierOf({ pro: true, business: true }), "business");
assert.equal(tierOf({ pro: false, admin: true }), "business");

// the business features are the ones that moved off Pro; personal ones stay on Pro
const by = (id: string) => PLAN_FEATURES.find((f) => f.id === id)!;
for (const id of ["trip_reports", "accounting", "leave_many", "leave_approval", "leave_audit"]) assert.equal(by(id).tier, "business", id);
for (const id of ["inbox", "telegram", "household", "personal_reports"]) assert.equal(by(id).tier, "pro", id);

// admin switches win; junk is ignored
const o = withOverrides({ trip_reports: "pro", telegram: "nonsense", nope: "business" });
assert.equal(o.find((f) => f.id === "trip_reports")!.tier, "pro");
assert.equal(o.find((f) => f.id === "telegram")!.tier, "pro", "a bad switch keeps the default");
assert.equal(o.length, PLAN_FEATURES.length);
assert.equal(withOverrides(null).find((f) => f.id === "trip_reports")!.tier, "business");
console.log("plan tiers ok");
