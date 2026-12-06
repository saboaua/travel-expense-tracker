/** Server side of the Pro limits: read them, find out who is Pro, count AI scans. Missing tables (migration not run) mean no limits. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_LIMITS, featureLocked, featureTier, gateTier, planReaches, upgradeName, monthKey, readLimits, scanStatus, selectLimits, type Limits, type ProFeature, type ScanStatus, type Who } from "@/lib/limits";
import { PLAN_COLS, isProActive } from "@/lib/plans";
import type { Tier } from "@/lib/plan-tiers";
import { NO_EXTRAS, readExtras, resolveWho, type Extras } from "@/lib/plan-access";
import { todayISO } from "@/lib/utils";

export async function loadLimits(db: SupabaseClient): Promise<Limits> {
  const { data, error } = await selectLimits((c) => db.from("pro_limits").select(c).eq("id", 1).maybeSingle());
  if (error || !data) return DEFAULT_LIMITS;
  return readLimits(data);
}

/** Everything the database says about a person's plan, before the split rules are applied. A missing table or function reads as Free. */
export async function planBase(db: SupabaseClient, userId: string): Promise<{ admin: boolean; ownPro: boolean; extras: Extras }> {
  const [profile, plan, ex] = await Promise.all([
    db.from("profiles").select("role").eq("id", userId).maybeSingle(),
    db.from("user_plans").select(PLAN_COLS).eq("user_id", userId).maybeSingle(),
    db.rpc("plan_extras", { p_user: userId }),
  ]);
  if (profile.data?.role === "admin") return { admin: true, ownPro: true, extras: NO_EXTRAS };
  return { admin: false, ownPro: !plan.error && isProActive(plan.data as { plan: "pro"; ends_on: string | null } | null, todayISO()), extras: ex.error ? NO_EXTRAS : readExtras(ex.data) };
}

/** Who this is for the plan checks: pro, business and whether they may use the business features. Pass the limits when you have them. */
export async function whoIs(db: SupabaseClient, userId: string, limits?: Limits): Promise<Who> {
  const [base, lim] = await Promise.all([planBase(db, userId), limits ? Promise.resolve(limits) : loadLimits(db)]);
  return resolveWho(base, base.extras, lim.plan, todayISO());
}

/** Can this person use a registry feature (for example "accounting") on their plan? Returns the plan it needs when not, so the message can name it. */
export async function planCheck(db: SupabaseClient, userId: string, featureId: string): Promise<{ ok: true } | { ok: false; needs: Tier }> {
  const limits = await loadLimits(db);
  const needs = featureTier(limits, featureId);
  return planReaches(await whoIs(db, userId, limits), needs) ? { ok: true } : { ok: false, needs };
}

/** The sentence for a locked trip report: it names the plan the admin has set for it. */
export async function reportsLockedMessage(db: SupabaseClient): Promise<string> {
  return `Excel reports are part of the ${upgradeName(gateTier(await loadLimits(db), "trip_reports"))} plan. Receipt photos stay free.`;
}

/** True when this person is held back from the feature today. */
export async function isLocked(db: SupabaseClient, userId: string, feature: ProFeature, today = todayISO()): Promise<boolean> {
  const limits = await loadLimits(db);
  return featureLocked(limits, await whoIs(db, userId, limits), feature, today);
}

export async function aiScansUsed(db: SupabaseClient, userId: string, today = todayISO()): Promise<number> {
  const { data, error } = await db.from("ai_scan_usage").select("count").eq("user_id", userId).eq("month", monthKey(today)).maybeSingle();
  return error ? 0 : Number(data?.count) || 0;
}

export async function countAiScan(db: SupabaseClient, userId: string, today = todayISO()): Promise<void> {
  const used = await aiScansUsed(db, userId, today);
  await db.from("ai_scan_usage").upsert({ user_id: userId, month: monthKey(today), count: used + 1 }, { onConflict: "user_id,month" });
}

export async function scanStatusFor(db: SupabaseClient, userId: string, today = todayISO()): Promise<ScanStatus & { who: Who }> {
  const limits = await loadLimits(db);
  const [who, used] = await Promise.all([whoIs(db, userId, limits), aiScansUsed(db, userId, today)]);
  return { ...scanStatus(limits, who, used, today), who };
}
