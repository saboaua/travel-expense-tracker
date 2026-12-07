import { mainOf, subsOf, MAIN_CATEGORIES } from "../src/lib/personal/main-categories";
let fails = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.error("FAIL", m, a, b); } };
eq(mainOf("Pool"), "Home", "pool is home");
eq(mainOf("street food"), "Food", "street food is food");
eq(mainOf("Produce"), "Food", "produce is food");
eq(mainOf("Mystery"), "Savings & other", "unknown falls back");
eq(mainOf("Pool", [{ name: "Pool", main: "Leisure" }]), "Leisure", "admin choice wins");
eq(mainOf("Pool", [{ name: "Pool", main: "nonsense" }]), "Home", "bad admin value ignored");
eq(subsOf("Home", ["Pool", "Clothing", "Tools"]), ["Pool", "Tools"], "subs of home");
eq(MAIN_CATEGORIES.length, 8, "eight mains");
if (fails) process.exit(1);
console.log("main-categories ok");
import { pickerGroups } from "../src/lib/personal/main-categories";
{
  const g = pickerGroups([{ name: "Coffee & snacks" }, { name: "Food" }, { name: "Personal care" }, { name: "House" }, { name: "Other" }]);
  const food = g.find((x) => x.main === "Food");
  const ok = JSON.stringify(food?.subs) === JSON.stringify(["Coffee & snacks", "Food"]) && g.find((x) => x.main === "Home")?.subs[0] === "House" && g.find((x) => x.main === "Transport")?.subs.includes("Fuel") && pickerGroups([], "Boat").some((x) => x.subs.includes("Boat"));
  if (!ok) { console.error("FAIL picker groups", JSON.stringify(g)); process.exit(1); }
}
import { groupByMain } from "../src/lib/personal/main-categories";
{
  const g = groupByMain(["Produce", "Clothing", "Pool", "Tools", "Other", "Mystery"]);
  const ok = JSON.stringify(g.map((x) => x.main)) === JSON.stringify(["Food", "Shopping", "Home", "Savings & other"]) && JSON.stringify(g[2].names) === JSON.stringify(["Pool", "Tools"]) && g[3].names.includes("Mystery");
  if (!ok) { console.error("FAIL groupByMain", JSON.stringify(g)); process.exit(1); }
}
