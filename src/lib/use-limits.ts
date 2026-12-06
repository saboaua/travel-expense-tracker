"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { DEFAULT_LIMITS, readLimits, selectLimits, type Limits, type Who } from "@/lib/limits";
import { loadPlanBase } from "@/lib/plan-client";
import { resolveWho } from "@/lib/plan-access";
import { todayISO } from "@/lib/utils";

export type LimitsInfo = { limits: Limits; who: Who; uid: string };

/** The Pro limits and who this person is (Pro, admin or Free). null while it loads. Offline or without the migration: no limits. */
export function useLimits(): LimitsInfo | null {
  const [info, setInfo] = useState<LimitsInfo | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const supabase = createClient();
        const { data: { session } } = await supabase.auth.getSession();
        const uid = session?.user.id;
        if (!uid) return;
        const [base, lim] = await Promise.all([
          loadPlanBase(supabase, uid),
          selectLimits((c) => supabase.from("pro_limits").select(c).eq("id", 1).maybeSingle()),
        ]);
        const limits = lim.error ? DEFAULT_LIMITS : readLimits(lim.data as unknown as Record<string, unknown> | null);
        if (live) setInfo({ limits, who: resolveWho(base, base.extras, limits.plan, todayISO()), uid });
      } catch { /* offline: nothing is limited */ }
    })();
    return () => { live = false; };
  }, []);
  return info;
}
