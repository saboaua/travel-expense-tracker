import { topicOf } from "../src/lib/personal/month-report";

// Topics: where the money went, whichever screen it was entered on
{
  const t = (area: string, category: string) => topicOf({ area, category });
  const chk = (got: string, want: string, m: string) => { if (got !== want) { console.error("FAIL topic", m, got, "!=", want); process.exit(1); } };
  chk(t("Food & dining", "Food & dining"), "Food", "a Wendy's receipt is Food");
  chk(t("Quick spend", "Street food"), "Food", "a food truck quick spend is Food");
  chk(t("Quick spend", "Coffee & snacks"), "Food", "coffee is Food");
  chk(t("Quick spend", "Transport"), "Transport", "bus is Transport");
  chk(t("Fuel", "Fuel"), "Transport", "fuel is Transport");
  chk(t("House & repairs", "Pool"), "Pool", "a project shows under its name");
  chk(t("House & repairs", "House"), "House & repairs", "house spend stays house");
  chk(t("Groceries", "Groceries"), "Groceries", "groceries stay");
  chk(t("Pets", "Pets"), "Pets", "your own type keeps its name");
  chk(t("Quick spend", "Other"), "Other spending", "other quick spend");
  chk(t("Shopping", "Pool"), "Pool", "a pool line bought in a shop is Pool");
  chk(t("Shopping", "Shopping"), "Shopping", "a plain shopping line stays Shopping");
}
console.log("ok month-report topics");

// Main and sub category of a line
import { mainLine } from "../src/lib/personal/month-report";
{
  const eq2 = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const ok = eq2(mainLine({ area: "Groceries", category: "Groceries" }), { main: "Food", sub: "Groceries" })
    && eq2(mainLine({ area: "Quick spend", category: "Street food" }), { main: "Food", sub: "Street food" })
    && eq2(mainLine({ area: "Shopping", category: "Pool" }), { main: "Home", sub: "Pool" })
    && eq2(mainLine({ area: "Shopping", category: "Clothing" }), { main: "Shopping", sub: "Clothing" })
    && eq2(mainLine({ area: "Food & dining", category: "Food & dining" }), { main: "Food", sub: "Eating out" })
    && eq2(mainLine({ area: "Personal care", category: "Personal care" }), { main: "Health & care", sub: "Personal care" })
    && eq2(mainLine({ area: "Fuel", category: "Fuel" }), { main: "Transport", sub: "Fuel" })
    && eq2(mainLine({ area: "Quick spend", category: "Other" }), { main: "Savings & other", sub: "Other" });
  if (!ok) { console.error("FAIL mainLine"); process.exit(1); }
}
