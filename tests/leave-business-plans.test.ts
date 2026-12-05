// Business Pro plan rules that run in the browser and the admin routes: reading admin input, offered periods, and who can start another business.
import { canStartBusiness, onSale, parseBusinessPlan, planMonthsFree, planPeriods, planPrice, placesText, type BusinessPlan } from "../src/lib/leave/business-plans";

let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

const good = { name: "  Team  plan ", businesses: "3", seats: "15", monthly_price: "25", yearly_price: "250" };
const r = parseBusinessPlan(good);
eq("good plan parses", r.ok && [r.value.name, r.value.businesses, r.value.seats, r.value.monthly_price, r.value.yearly_price, r.value.active], ["Team plan", 3, 15, 25, 250, true]);
eq("empty people is unlimited", (parseBusinessPlan({ ...good, seats: "" }) as { value: { seats: number | null } }).value.seats, null);
eq("comma prices work", (parseBusinessPlan({ ...good, monthly_price: "9,5" }) as { value: { monthly_price: number } }).value.monthly_price, 9.5);
eq("hidden stays hidden", (parseBusinessPlan({ ...good, active: false }) as { value: { active: boolean } }).value.active, false);
for (const [m, bad] of [["no name", { ...good, name: " " }], ["long name", { ...good, name: "x".repeat(41) }], ["one business", { ...good, businesses: 1 }], ["fifty-one businesses", { ...good, businesses: 51 }], ["fractions", { ...good, businesses: 2.5 }], ["zero people", { ...good, seats: 0 }], ["negative price", { ...good, monthly_price: -1 }], ["text price", { ...good, yearly_price: "free" }]] as const)
  eq(`${m} is refused`, parseBusinessPlan(bad as Record<string, unknown>).ok, false);

const plan = (o: Partial<BusinessPlan> = {}): BusinessPlan => ({ id: "p", name: "Team", businesses: 3, seats: 15, monthly_price: 25, yearly_price: 250, active: true, sort: 0, ...o });
eq("both periods offered", planPeriods(plan()), ["monthly", "yearly"]);
eq("a zero price is not offered", planPeriods(plan({ monthly_price: 0 })), ["yearly"]);
eq("no price, not on sale", onSale(plan({ monthly_price: 0, yearly_price: 0 })), false);
eq("hidden, not on sale", onSale(plan({ active: false })), false);
eq("prices by period", [planPrice(plan(), "monthly"), planPrice(plan(), "yearly")], [25, 250]);
eq("yearly shows two months free", planMonthsFree(plan()), 2);
eq("places text", [placesText(15), placesText(1), placesText(null)], ["15 people per business", "1 person per business", "Unlimited people"]);
eq("free owner with one business cannot start another", canStartBusiness({ cap: 1, owned: 1 }), false);
eq("free owner with none can start one", canStartBusiness({ cap: 1, owned: 0 }), true);
eq("a plan with room can start another", canStartBusiness({ cap: 3, owned: 2 }), true);
eq("a full plan cannot", canStartBusiness({ cap: 3, owned: 3 }), false);

if (fail) { console.error(`${fail} failed`); process.exit(1); }
console.log("leave business plans ok");
