/** Business plans, feature switches and the places on the schedule. Mirrors the database functions so screens can explain a refusal before it happens. */

export type FeatureKey = "export" | "ai_scans" | "self_approve" | "audit_full" | "schedule_tools" | "jobs_unlimited" | "invoicing" | "booking" | "routes" | "reports";
export const FEATURES: readonly { key: FeatureKey; label: string; hint: string }[] = [
  { key: "export", label: "Excel and PDF export", hint: "Download who took what, per person." },
  { key: "ai_scans", label: "AI receipt scans", hint: "Read receipts with AI instead of on-device text reading only." },
  { key: "self_approve", label: "Self-approve and mixed modes", hint: "People approve their own requests." },
  { key: "audit_full", label: "Full audit log", hint: "Every change, with who made it." },
  { key: "schedule_tools", label: "Schedule tools", hint: "Copy a week of the schedule to the next." },
  { key: "invoicing", label: "Invoices and materials", hint: "Make invoices and receipts for jobs, keep a materials list, send them to clients." },
  { key: "jobs_unlimited", label: "Unlimited clients", hint: "Keep more than the free number of clients on Jobs." },
  { key: "booking", label: "Client booking link", hint: "A page where clients pick a day and time and send you a request." },
  { key: "routes", label: "Repeating visits and routes", hint: "Weekly or monthly visits that are made for you, with each person's route for the day." },
  { key: "reports", label: "Service reports for clients", hint: "When a job is done, send the client a page with what was done, readings and photos, under your logo." },
];
export const isFeatureKey = (v: unknown): v is FeatureKey => FEATURES.some((f) => f.key === v);

export type PlanRow = { plan: "free" | "paid"; tier?: string | null; seat_limit?: number | null; source: "free" | "paid" | "admin"; ends_on?: string | null };
export type Override = { feature: FeatureKey; enabled: boolean };

const running = (p: Pick<PlanRow, "ends_on">, today: string) => !p.ends_on || p.ends_on >= today;
export const paidActive = (p: PlanRow | null | undefined, today: string) => !!p && p.plan === "paid" && running(p, today);

/** What a business can use: a running paid plan has everything, a free one has nothing extra, and an admin switch on one feature wins either way. */
export function resolveFeatures(plan: PlanRow | null | undefined, overrides: readonly Override[], today: string): Record<FeatureKey, boolean> {
  const base = paidActive(plan, today);
  const out = Object.fromEntries(FEATURES.map((f) => [f.key, base])) as Record<FeatureKey, boolean>;
  for (const o of overrides) if (isFeatureKey(o.feature)) out[o.feature] = o.enabled;
  return out;
}

/** The database's own answer to "what can this business use" (leave_features), or the local working-out when the database has not got it yet (SQL not run). The database is the one that enforces, so its answer wins. */
export function featuresFrom(server: unknown, fallback: Record<FeatureKey, boolean>): Record<FeatureKey, boolean> {
  if (!server || typeof server !== "object") return fallback;
  const o = server as Record<string, unknown>;
  const out = { ...fallback };
  for (const f of FEATURES) if (typeof o[f.key] === "boolean") out[f.key] = o[f.key] as boolean;
  return out;
}
/** The places the database allows, or the local working-out. */
export const placesFrom = (server: unknown, fallback: number): number => {
  const n = server && typeof server === "object" ? (server as Record<string, unknown>)._places : null;
  return typeof n === "number" && n > 0 ? n : fallback;
};

export const FREE_PLACES = 4;
/** How many people can be on the schedule. A paid plan sets it (or is wide open), an admin grant can raise a free business, else the free number. */
export function placesLimit(plan: PlanRow | null | undefined, freePlaces: number, today: string): number {
  if (plan && paidActive(plan, today)) return plan.seat_limit ?? 1000;
  if (plan && plan.source === "admin" && plan.seat_limit != null && running(plan, today)) return plan.seat_limit;
  return freePlaces;
}

export type SeatMember = { role: string; on_schedule: boolean; status: "invited" | "joined" | "removed"; invite_expires_at?: string | null };
/** People on the schedule who use a place: joined, or invited and not expired. View only people and anyone off the schedule take none. */
export function placesUsed(members: readonly SeatMember[], now: Date): number {
  return members.filter((m) => m.on_schedule && m.role !== "view" && (m.status === "joined" || (m.status === "invited" && !!m.invite_expires_at && Date.parse(m.invite_expires_at) > now.getTime()))).length;
}

export type InviteState = { state: "joined" | "invited" | "expired" | "removed"; daysLeft: number };
export function inviteState(m: { status: "invited" | "joined" | "removed"; invite_expires_at?: string | null }, now: Date): InviteState {
  if (m.status !== "invited") return { state: m.status, daysLeft: 0 };
  const left = m.invite_expires_at ? Math.ceil((Date.parse(m.invite_expires_at) - now.getTime()) / 86_400_000) : 0;
  return left > 0 ? { state: "invited", daysLeft: left } : { state: "expired", daysLeft: 0 };
}

/** Clients the free plan holds on Jobs. Mirrors jobs_free_clients() in the database. */
export const FREE_CLIENTS = 10;
