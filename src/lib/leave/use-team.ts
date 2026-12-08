"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { DayPart } from "@/lib/leave/days";

export type TeamRow = { request_id: string; member_id: string; who: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; /** the days in between (vacation; sick leave is always whole) */ mid_part?: DayPart; status: "approved" | "pending";
  /** vacation, or sick for people who may see sick leave, or away for everyone else */ kind: "vacation" | "sick" | "away" };
type SickTeam = { sick_id: string; member_id: string; who: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; status: string; kind: "sick" | "away" };

/** Who is away between two dates. Everyone in the business can ask; the database hides waiting requests from people who may not see them. */
export function useTeam(orgId: string, from: string, to: string, version = 0) {
  const [state, setState] = useState<{ loading: boolean; rows: TeamRow[]; failed: boolean }>({ loading: true, rows: [], failed: false });
  useEffect(() => {
    let live = true;
    void (async () => {
      const supabase = createClient();
      const [r, k] = await Promise.all([supabase.rpc("leave_team_calendar", { p_org: orgId, p_from: from, p_to: to }), supabase.rpc("leave_team_sick", { p_org: orgId, p_from: from, p_to: to })]);
      // sick leave is optional: an older database without it still shows vacation
      const sick = k.error ? [] : ((k.data ?? []) as SickTeam[]).map((x): TeamRow => ({ request_id: x.sick_id, member_id: x.member_id, who: x.who, from_date: x.from_date, from_part: x.from_part, to_date: x.to_date, to_part: x.to_part, status: x.kind === "sick" && x.status === "reported" ? "pending" : "approved", kind: x.kind }));
      const vac = r.error ? [] : ((r.data ?? []) as Omit<TeamRow, "kind">[]).map((x): TeamRow => ({ ...x, kind: "vacation" }));
      if (live) setState({ loading: false, rows: [...vac, ...sick], failed: !!r.error });
    })();
    return () => { live = false; };
  }, [orgId, from, to, version]);
  return state;
}
