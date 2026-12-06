/** Turns what the database knows about a person into the Who the limits read. One place, used by the server and the browser. */
import type { PlanRules, Who } from "@/lib/limits";

export type Extras = { business: boolean; grandfathered: boolean; spouse_pro: boolean };
export const NO_EXTRAS: Extras = { business: false, grandfathered: false, spouse_pro: false };

/** What plan_extras returns. Anything odd (the migration is not run yet, an error) reads as nothing extra. */
export function readExtras(raw: unknown): Extras {
  if (!raw || typeof raw !== "object") return NO_EXTRAS;
  const o = raw as Record<string, unknown>;
  return { business: o.business === true, grandfathered: o.grandfathered === true, spouse_pro: o.spouse_pro === true };
}

/** True from the day the admin set for the split. Before it, Pro still has the business features. */
export const splitStarted = (rules: Pick<PlanRules, "split_from">, today: string) => !!rules.split_from && rules.split_from <= today;

/** Pro in any of its forms: your own plan, a Business plan (it includes Pro for the owner), or being the spouse of a Pro person. */
export const hasProAny = (ownPro: boolean, extras: Extras) => ownPro || extras.business || extras.spouse_pro;

/**
 * The person for the plan checks.
 * - Admins have everything.
 * - A Business plan has everything, and Pro for the owner.
 * - Pro people use the business features until the split starts; after it, only those who kept them (and only while their Pro lasts).
 */
export function resolveWho(base: { ownPro: boolean; admin: boolean }, extras: Extras, rules: Pick<PlanRules, "split_from">, today: string): Who {
  if (base.admin) return { pro: true, admin: true, business: true, biz: true };
  const pro = hasProAny(base.ownPro, extras);
  const keeps = pro && (!splitStarted(rules, today) || (base.ownPro && extras.grandfathered));
  return { pro, admin: false, business: extras.business, biz: extras.business || keeps };
}
