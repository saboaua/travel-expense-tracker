// A quick spend tagged to a receipt type counts once: in that type, not in Quick spend
import { spentByArea, spentByTypeId, type MonthInputs } from "../src/lib/personal/budget";
const inp: MonthInputs = { groceries: [{ total: 42.9, currency: "AWG", area: "other", type_id: "food" }], utilities: [], projects: [],
  spends: [{ amount: 40, currency: "AWG", category: "Food", type_id: "food" }, { amount: 30, currency: "AWG", category: "Other" }, { amount: 25, currency: "AWG", category: "House", type_id: "food" }] };
const area = spentByArea(inp, "AWG"), types = spentByTypeId(inp, "AWG");
const ok = area.quick === 30 && area.house === 25 && types.food === 82.9;
if (!ok) { console.error("FAIL quick in type", area, types); process.exit(1); }
console.log("quick-in-type ok");
