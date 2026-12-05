"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { DayPart } from "@/lib/leave/days";

export type TeamRow = { request_id: string; member_id: string; who: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; status: "approved" | "pending" };

/** Who is away between two dates. Everyone in the business can ask; the database hides waiting requests from people who may not see them. */
export function useTeam(orgId: string, from: string, to: string, version = 0) {
  const [state, setState] = useState<{ loading: boolean; rows: TeamRow[]; failed: boolean }>({ loading: true, rows: [], failed: false });
  useEffect(() => {
    let live = true;
    void (async () => {
      const r = await createClient().rpc("leave_team_calendar", { p_org: orgId, p_from: from, p_to: to });
      if (live) setState({ loading: false, rows: r.error ? [] : ((r.data ?? []) as TeamRow[]), failed: !!r.error });
    })();
    return () => { live = false; };
  }, [orgId, from, to, version]);
  return state;
}
