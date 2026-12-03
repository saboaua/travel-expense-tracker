import type { SupabaseClient } from "@supabase/supabase-js";
import { AWG_PER_USD } from "@/lib/personal/dashboard";

/** The rate used when none is saved: the florin's peg. */
export const DEFAULT_USD_AWG = AWG_PER_USD;
export const validRate = (n: unknown): number => { const v = Number(n); return Number.isFinite(v) && v > 0 && v < 1000 ? v : DEFAULT_USD_AWG; };

/** The USD to AWG rate the admin set (AWG per 1 USD). Before the database update is run, or if it cannot be read: 1.79. */
export async function getUsdAwgRate(supabase: Pick<SupabaseClient, "from">): Promise<number> {
  try {
    const { data, error } = await supabase.from("app_settings").select("usd_awg_rate").eq("id", 1).single();
    return error || !data ? DEFAULT_USD_AWG : validRate((data as { usd_awg_rate: unknown }).usd_awg_rate);
  } catch { return DEFAULT_USD_AWG; }
}
