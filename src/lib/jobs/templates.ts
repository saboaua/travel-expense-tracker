import { SUGGESTED } from "@/lib/jobs/fields";
import { TRADES, tradeOf, type Trade } from "@/lib/jobs/trades";

/**
 * What a kind of business starts with. One template per trade: the job types, the form the field person fills in at the end of a job, and the booking link.
 * The wizard, Manage → Business and the Jobs tab all read this, so the list of what is installed is written once.
 */
export const LEAVE_ONLY = "none";
export type Template = { trade: Trade; lines: string[] };

export const templateOf = (id: string | null | undefined): Template | null => {
  const trade = tradeOf(id);
  if (!trade) return null;
  const fields = SUGGESTED[trade.id] ?? [];
  return {
    trade,
    lines: [
      `Job types: ${trade.types.map((t) => t.label.toLowerCase()).join(", ")}`,
      `A finish form with ${fields.length} questions your team fills in (you can change it)`,
      "Clients, job orders, materials, invoices and revenue",
      "A booking link with your logo",
    ],
  };
};
export const TEMPLATES: readonly Template[] = TRADES.map((t) => templateOf(t.id)!);

/** The rows that put a trade's finish form on a business that has none yet. */
export const seedRows = (orgId: string, trade: string | null | undefined) =>
  (SUGGESTED[trade ?? ""] ?? []).map((s, i) => ({ org_id: orgId, kind: null, label: s.label, field_type: s.field_type, options: s.options ?? [], required: s.required ?? false, sort: i + 1 }));

/** The minimal slice of the database client the seeding needs, so it can be tested without a browser. */
export type SeedDb = { from: (t: "job_fields") => { select: (c: string, o: { count: "exact"; head: true }) => { eq: (c: string, v: string) => PromiseLike<{ count: number | null; error: { message: string } | null }> }; insert: (rows: ReturnType<typeof seedRows>) => PromiseLike<{ error: { message: string } | null }> } };

/** Adds the trade's finish form once. A business that already has a form is left alone. Returns how many questions were added. */
export async function seedFields(db: SeedDb, orgId: string, trade: string | null | undefined): Promise<number> {
  const rows = seedRows(orgId, trade);
  if (rows.length === 0) return 0;
  const have = await db.from("job_fields").select("id", { count: "exact", head: true }).eq("org_id", orgId);
  if (have.error || (have.count ?? 0) > 0) return 0;
  const r = await db.from("job_fields").insert(rows);
  return r.error ? 0 : rows.length;
}
