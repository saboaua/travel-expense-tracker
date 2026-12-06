import assert from "node:assert/strict";
import { DEFAULT_LIMITS } from "../src/lib/limits";
import { featureLine, planCards } from "../src/lib/plan-cards";
import { PLAN_FEATURES } from "../src/lib/plan-tiers";

const cards = planCards(PLAN_FEATURES, DEFAULT_LIMITS, 4);
assert.deepEqual(cards.map((c) => c.tier), ["free", "pro", "business"]);
assert.equal(cards[0].intro, null);
assert.equal(cards[1].intro, "Everything in Free");
assert.equal(cards[2].intro, "Everything in Pro, for the owner");

// every feature is on exactly one card, so nothing is listed twice
const all = cards.flatMap((c) => c.lines);
assert.equal(all.length, PLAN_FEATURES.length);
assert.equal(new Set(all).size, all.length);

// the Free card shows the real limits
const free = cards[0].lines.join("|");
assert.ok(free.includes(`${DEFAULT_LIMITS.free_ai_scans} AI receipt scans a month`), free);
assert.ok(free.includes("up to 4 people"), free);
assert.ok(free.includes(`${DEFAULT_LIMITS.free_projects} active projects`), free);
assert.ok(planCards(PLAN_FEATURES, DEFAULT_LIMITS, 6)[0].lines.join("|").includes("up to 6 people"), "the people limit follows the admin setting");

// without limits loaded, the plain label is used and nothing breaks
const scans = PLAN_FEATURES.find((f) => f.id === "ai_scans")!;
assert.equal(featureLine(scans, null, 4), "AI receipt scans");
// a feature moved up a plan drops its limit text
assert.equal(featureLine({ ...scans, tier: "pro" }, DEFAULT_LIMITS, 4), "AI receipt scans");
console.log("plan cards ok");
