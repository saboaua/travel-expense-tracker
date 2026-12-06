"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { loadPlanBase } from "@/lib/plan-client";
import { hasProAny } from "@/lib/plan-access";

/** Whether this person has Pro today: their own plan, a Business plan (it includes Pro), or a Pro spouse. null while it loads. Admins always have it. Offline or without the migration, it is free. */
export function usePro(): boolean | null {
  const [pro, setPro] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const supabase = createClient();
        const { data: { session } } = await supabase.auth.getSession();
        const uid = session?.user.id;
        if (!uid) return live && setPro(false);
        const b = await loadPlanBase(supabase, uid);
        if (live) setPro(b.admin || hasProAny(b.ownPro, b.extras));
      } catch { if (live) setPro(false); }
    })();
    return () => { live = false; };
  }, []);
  return pro;
}
