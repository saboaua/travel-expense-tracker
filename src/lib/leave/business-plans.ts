/** Business Pro plans. Free is one business; a plan belongs to the owner and sets how many businesses and how many people in each. */
import { monthsFree, offeredPeriods, priceFor, type PayPeriod } from "@/lib/payments";

export const FREE_BUSINESSES = 1;

export type BusinessPlan = { id: string; name: string; businesses: number; seats: number | null; monthly_price: number; yearly_price: number; active: boolean; sort: number };
export const BUSINESS_PLAN_COLS = "id, name, businesses, seats, monthly_price, yearly_price, active, sort";

/** What the signed-in person has (the database function leave_my_plan). */
export type MyBusinessPlan = { cap: number; owned: number; plan_name: string | null; seats: number | null; period: PayPeriod | null; ends_on: string | null; running: boolean; locked: string[] };
export const NO_PLAN: MyBusinessPlan = { cap: FREE_BUSINESSES, owned: 0, plan_name: null, seats: null, period: null, ends_on: null, running: false, locked: [] };

/** Can this person start another business? */
export const canStartBusiness = (p: Pick<MyBusinessPlan, "cap" | "owned">) => p.owned < p.cap;

/** Prices of one plan in the shape the Pro price helpers expect, so periods, "months free" and amounts work the same way. */
export const planPrices = (p: Pick<BusinessPlan, "monthly_price" | "yearly_price">) => ({ monthly_price: Number(p.monthly_price), yearly_price: Number(p.yearly_price) });
export const planPeriods = (p: BusinessPlan): PayPeriod[] => offeredPeriods(planPrices(p));
export const planPrice = (p: BusinessPlan, period: PayPeriod) => priceFor(planPrices(p), period);
export const planMonthsFree = (p: BusinessPlan) => monthsFree(planPrices(p));
/** A plan is on sale when it is active and has at least one price. */
export const onSale = (p: BusinessPlan) => p.active && planPeriods(p).length > 0;

export const placesText = (seats: number | null) => (seats == null ? "Unlimited people" : `${seats} ${seats === 1 ? "person" : "people"} per business`);
export const businessesText = (n: number) => `${n} businesses`;

const num = (v: unknown) => { const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : NaN; };
const money = (v: unknown) => { const n = num(v); return n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : null; };

/** Read admin input for a plan. Returns what to save, or the sentence that says what to fix. */
export function parseBusinessPlan(body: Record<string, unknown>): { ok: true; value: Omit<BusinessPlan, "id"> } | { ok: false; error: string } {
  const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 40) return { ok: false, error: "Give the plan a name of up to 40 characters." };
  const businesses = num(body.businesses);
  if (!Number.isInteger(businesses) || businesses < 2 || businesses > 50) return { ok: false, error: "A plan allows between 2 and 50 businesses. The free plan already has one." };
  const unlimited = body.seats === null || body.seats === "" || body.seats === undefined;
  const seats = unlimited ? null : num(body.seats);
  if (seats !== null && (!Number.isInteger(seats) || seats < 1 || seats > 1000)) return { ok: false, error: "People per business must be a whole number from 1 to 1000, or empty for unlimited." };
  const monthly = money(body.monthly_price), yearly = money(body.yearly_price);
  if (monthly == null || yearly == null) return { ok: false, error: "Enter the monthly and yearly price as numbers. Use 0 for a period you do not offer." };
  const sort = Number.isInteger(num(body.sort)) ? num(body.sort) : 0;
  return { ok: true, value: { name, businesses, seats, monthly_price: monthly, yearly_price: yearly, active: body.active !== false, sort } };
}
