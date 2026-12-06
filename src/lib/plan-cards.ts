import { TIER_LABEL, startsAt, type PlanFeature, type Tier } from "@/lib/plan-tiers";
import type { Limits } from "@/lib/limits";

/** The Free limit shown next to a feature, in words: "10 AI receipt scans a month". */
export function featureLine(f: PlanFeature, limits: Limits | null, places: number): string {
  if (!f.limit || f.tier !== "free") return f.label;
  switch (f.limit) {
    case "ai_scans": return limits ? `${limits.free_ai_scans} AI receipt scans a month` : f.label;
    case "documents": return limits ? `${limits.free_documents} documents` : f.label;
    case "price_watches": return limits ? `${limits.free_price_watches} price watches` : f.label;
    case "projects": return limits ? `${limits.free_projects} active projects` : f.label;
    case "trips": return "Vacation trips, one at a time";
    case "people": return `Leave tracker for 1 business, up to ${places} people`;
  }
}

export type CardLines = { tier: Tier; title: string; intro: string | null; lines: string[] };

/** The three cards: Free lists its own features with limits, Pro and Business list what they add. */
export function planCards(features: PlanFeature[], limits: Limits | null, places: number): CardLines[] {
  const own = (t: Tier) => startsAt(features, t).map((f) => featureLine(f, limits, places));
  return [
    { tier: "free", title: TIER_LABEL.free, intro: null, lines: own("free") },
    { tier: "pro", title: TIER_LABEL.pro, intro: "Everything in Free", lines: own("pro") },
    { tier: "business", title: TIER_LABEL.business, intro: "Everything in Pro, for the owner", lines: own("business") },
  ];
}
