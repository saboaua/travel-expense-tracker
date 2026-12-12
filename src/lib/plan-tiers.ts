/**
 * Free, Pro (personal) and Business: which plan each feature starts at. This is the one list the pricing page, the admin plan screen and the
 * plan checks read, so moving a feature between plans means changing one line here (or one switch in admin once overrides are saved).
 * Higher plans always include what a lower plan has. Business includes Pro for the owner.
 */
export type Tier = "free" | "pro" | "business";
export const TIERS: Tier[] = ["free", "pro", "business"];
export const TIER_LABEL: Record<Tier, string> = { free: "Free", pro: "Pro", business: "Business" };
export const TIER_RANK: Record<Tier, number> = { free: 0, pro: 1, business: 2 };

export type PlanFeature = {
  id: string;
  /** Short line for the pricing page and the admin screen */
  label: string;
  group: "personal" | "business";
  /** The first plan that includes it */
  tier: Tier;
  /** The Free limit that applies when the feature is on Free, from the limits row: "10 AI receipt scans a month" */
  limit?: "ai_scans" | "documents" | "price_watches" | "projects" | "people" | "trips";
};

export const PLAN_FEATURES: PlanFeature[] = [
  { id: "budget", label: "Budget, spending, groceries, savings", group: "personal", tier: "free" },
  { id: "ai_scans", label: "AI receipt scans", group: "personal", tier: "free", limit: "ai_scans" },
  { id: "documents", label: "Documents", group: "personal", tier: "free", limit: "documents" },
  { id: "price_watches", label: "Price watches", group: "personal", tier: "free", limit: "price_watches" },
  { id: "inbox", label: "Bills and orders by email", group: "personal", tier: "pro" },
  { id: "telegram", label: "Telegram: save, summaries, questions", group: "personal", tier: "pro" },
  { id: "doc_reminders", label: "Document expiry reminders", group: "personal", tier: "pro" },
  { id: "household", label: "Shared household list and cards", group: "personal", tier: "pro" },
  { id: "personal_reports", label: "Excel and PDF reports", group: "personal", tier: "pro" },
  { id: "personal_trips", label: "Vacation trips with spending, documents and places", group: "personal", tier: "free", limit: "trips" },
  { id: "multi_trips", label: "Several trips at the same time", group: "personal", tier: "pro" },
  { id: "trips", label: "Trips and business expenses", group: "business", tier: "free" },
  { id: "projects", label: "Active projects", group: "business", tier: "free", limit: "projects" },
  { id: "leave_one", label: "Leave tracker for one business", group: "business", tier: "free", limit: "people" },
  { id: "trip_reports", label: "Trip and project reports", group: "business", tier: "business" },
  { id: "accounting", label: "Accounting export", group: "business", tier: "business" },
  { id: "leave_many", label: "More than one business", group: "business", tier: "business" },
  { id: "leave_approval", label: "Self-approve and mixed approval", group: "business", tier: "business" },
  { id: "leave_audit", label: "Full audit log, logo on exports", group: "business", tier: "business" },
  { id: "jobs_free", label: "Jobs and up to 10 clients", group: "business", tier: "free" },
  { id: "schedule_tools", label: "Schedule tools: copy a week to the next", group: "business", tier: "business" },
  { id: "jobs_invoicing", label: "Invoices, receipts and a materials list", group: "business", tier: "business" },
  { id: "jobs_revenue", label: "Monthly revenue and client statements", group: "business", tier: "business" },
  { id: "jobs_reports", label: "Service reports sent to clients", group: "business", tier: "business" },
  { id: "jobs_routes", label: "Repeating visits and routes", group: "business", tier: "business" },
  { id: "jobs_booking", label: "Client booking link", group: "business", tier: "business" },
  { id: "jobs_clients", label: "Unlimited clients", group: "business", tier: "business" },
];

export const rankOf = (t: Tier) => TIER_RANK[t];
export const isTier = (v: unknown): v is Tier => v === "free" || v === "pro" || v === "business";

/** Does a person on `have` get a feature that starts at `starts`? */
export const includes = (have: Tier, starts: Tier) => rankOf(have) >= rankOf(starts);

/** The plan a person is on: Business beats Pro beats Free. Admins have everything. */
export function tierOf(who: { pro: boolean; business?: boolean; admin?: boolean }): Tier {
  if (who.admin || who.business) return "business";
  return who.pro ? "pro" : "free";
}

/** Features as the admin has set them: `overrides` (saved switches) win over the defaults above. Unknown ids and bad tiers are ignored. */
export function withOverrides(overrides: Record<string, unknown> | null | undefined): PlanFeature[] {
  return PLAN_FEATURES.map((f) => { const o = overrides?.[f.id]; return isTier(o) ? { ...f, tier: o } : f; });
}

/** What a plan card lists: what starts at that plan (the plan above it adds only its own). */
export const startsAt = (features: PlanFeature[], tier: Tier) => features.filter((f) => f.tier === tier);

/** Everything a plan gives, with the plans below included. */
export const givenBy = (features: PlanFeature[], tier: Tier) => features.filter((f) => includes(tier, f.tier));
