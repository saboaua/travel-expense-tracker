import assert from "node:assert/strict";
import { FREE_TRIPS, tripsStatus } from "../src/lib/personal/trip-limit";

assert.equal(FREE_TRIPS, 1);
assert.deepEqual(tripsStatus(false, 0), { limit: 1, active: 0, full: false });
assert.equal(tripsStatus(false, 1).full, true, "one active trip fills Free");
assert.equal(tripsStatus(false, 3).full, true, "someone with more trips from before cannot add another");
assert.deepEqual(tripsStatus(true, 12), { limit: null, active: 12, full: false });
assert.equal(tripsStatus(false, -2).active, 0);
console.log("trip limit ok");
