import type { SupabaseClient } from "@supabase/supabase-js";
import { planBase } from "@/lib/limits-server";
import { hasProAny } from "@/lib/plan-access";

/** True for an admin, or for anyone with Pro today: their own plan, a Business plan (it includes Pro), or a Pro spouse. A missing table (migration not run) means free. */
export async function hasPro(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const b = await planBase(supabase, userId);
  return b.admin || hasProAny(b.ownPro, b.extras);
}
