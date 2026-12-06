"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { NO_EXTRAS, readExtras, type Extras } from "@/lib/plan-access";
import { PLAN_COLS, isProActive } from "@/lib/plans";
import { todayISO } from "@/lib/utils";

/** What the browser can learn about the signed-in person's plan: admin, their own Pro, and the extras (Business plan, kept features, Pro spouse). Missing tables read as Free. */
export async function loadPlanBase(supabase: SupabaseClient, uid: string): Promise<{ admin: boolean; ownPro: boolean; extras: Extras }> {
  const [prof, plan, ex] = await Promise.all([
    supabase.from("profiles").select("role").eq("id", uid).maybeSingle(),
    supabase.from("user_plans").select(PLAN_COLS).eq("user_id", uid).maybeSingle(),
    supabase.rpc("plan_extras", { p_user: uid }),
  ]);
  const admin = prof.data?.role === "admin";
  return { admin, ownPro: admin || (!plan.error && isProActive(plan.data as { plan: "pro"; ends_on: string | null } | null, todayISO())), extras: ex.error ? NO_EXTRAS : readExtras(ex.data) };
}
