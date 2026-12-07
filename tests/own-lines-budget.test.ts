// A receipt line in one of your own categories counts in that type, once, and comes out of Groceries
import { spentByArea, spentByTypeId, type MonthInputs } from "../src/lib/personal/budget";
const inp: MonthInputs = { groceries: [{ total: 100, currency: "AWG", area: "groceries", type_id: null }], utilities: [], projects: [], spends: [],
  shopping: [{ amount: 20, currency: "AWG" }, { amount: 6.5, currency: "AWG", type_id: "pets" }, { amount: 30, currency: "AWG", type_id: "auto" }] };
const a = spentByArea(inp, "AWG"), t = spentByTypeId(inp, "AWG");
if (!(a.groceries === 43.5 && a.shopping === 20 && t.pets === 6.5 && t.auto === 30)) { console.error("FAIL own lines", a, t); process.exit(1); }
console.log("own-lines-budget ok");
