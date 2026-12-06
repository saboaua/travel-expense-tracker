import { NextResponse } from "next/server";
import { isMissingColumn } from "@/lib/columns";
import { requireAdminService } from "@/lib/admin-roles-api";
import { logAudit } from "@/lib/audit";
import { DEFAULT_PLAN_RULES, readPlanRules, selectLimits } from "@/lib/limits";
import { isTier, PLAN_FEATURES, type Tier } from "@/lib/plan-tiers";

export const dynamic = "force-dynamic";
const SETUP = "Plans are not set up yet. Run supabase/migration_plans_1.sql in the Supabase SQL Editor.";
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export async function GET() {
  const ctx = await requireAdminService();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  const { data } = await selectLimits((c) => ctx.admin.from("pro_limits").select(c).eq("id", 1).maybeSingle());
  const rules = data ? readPlanRules(data as unknown as Record<string, unknown>) : DEFAULT_PLAN_RULES;
  const { count } = await ctx.admin.from("plan_grandfathered").select("user_id", { count: "exact", head: true });
  const ready = !!data && "feature_tiers" in (data as object);
  return NextResponse.json({ rules, ready, keeping: count ?? 0, today: new Date().toLocaleDateString("en-CA", { timeZone: "America/Aruba" }) });
}

/** `{ tiers }` saves the per-feature plan switches. `{ split_from, grandfather, grandfather_until }` starts, moves or clears the split. */
export async function PUT(request: Request) {
  const ctx = await requireAdminService();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;

  if (body.tiers && typeof body.tiers === "object") {
    const known = new Set(PLAN_FEATURES.map((f) => f.id));
    const tiers: Record<string, Tier> = {};
    for (const [k, v] of Object.entries(body.tiers as Record<string, unknown>)) if (known.has(k) && isTier(v)) tiers[k] = v;
    const { error } = await ctx.admin.from("pro_limits").upsert({ id: 1, feature_tiers: tiers, updated_at: new Date().toISOString() }, { onConflict: "id" });
    if (error) return NextResponse.json({ error: isMissingColumn(error) ? SETUP : error.message }, { status: isMissingColumn(error) ? 400 : 500 });
    await logAudit({ actorId: ctx.me.id, actorEmail: ctx.me.email, action: "plans.features_updated", entityType: "settings", entityId: "pro_limits", details: { tiers } }).catch(() => {});
    return NextResponse.json({ ok: true, tiers });
  }

  if ("split_from" in body) {
    const from = body.split_from === null || body.split_from === "" ? null : body.split_from;
    const mode = body.grandfather === "fixed_date" ? "fixed_date" : "plan_ends";
    const until = body.grandfather_until === null || body.grandfather_until === "" || body.grandfather_until === undefined ? null : body.grandfather_until;
    if (from !== null && !isDay(from)) return NextResponse.json({ error: "Choose the first day as a date." }, { status: 400 });
    if (until !== null && !isDay(until)) return NextResponse.json({ error: "Choose the last day as a date." }, { status: 400 });
    if (from && mode === "fixed_date" && (!until || until < from)) return NextResponse.json({ error: "The last day for current Pro people must come after the first day." }, { status: 400 });
    const { data, error } = await ctx.admin.rpc("plan_set_split", { p_from: from, p_mode: mode, p_until: mode === "fixed_date" ? until : null });
    if (error) return NextResponse.json({ error: /plan_set_split|does not exist|column/.test(error.message) ? SETUP : error.message }, { status: 500 });
    await logAudit({ actorId: ctx.me.id, actorEmail: ctx.me.email, action: "plans.split_set", entityType: "settings", entityId: "pro_limits", details: { from, mode, until, keeping: data } }).catch(() => {});
    return NextResponse.json({ ok: true, keeping: data ?? 0 });
  }
  return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
}
