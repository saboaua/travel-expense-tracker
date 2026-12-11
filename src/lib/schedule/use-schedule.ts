"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Shift } from "@/lib/schedule/shifts";

export type ScheduledShift = Shift & { who: string };
export type SchedulePerson = { member_id: string; who: string };

/** Turns a database refusal into a sentence for the person. */
export function scheduleMessage(raw?: string | null): string {
  if (!raw) return "Something went wrong. Check your connection and try again.";
  if (/plan_feature/.test(raw)) return "Copying a week is part of Business Pro.";
  if (/not_allowed|row-level security|permission denied/i.test(raw)) return "Only owners, HR and approvers can change the schedule.";
  if (/same_week/.test(raw)) return "Choose a different week to copy to.";
  if (/schedule_shifts|schedule_week|schedule_people|schema cache|does not exist/i.test(raw)) return "The schedule is not set up yet. Ask the owner to run supabase/migration_schedule_1.sql.";
  return "Could not save. Check your connection and try again.";
}

/** The shifts of a stretch of days, with names, and (for managers) who can be put on the schedule. Without the migration `setup` is true. */
export function useSchedule(orgId: string, from: string, to: string, manager: boolean) {
  const [state, setState] = useState<{ loading: boolean; setup: boolean; shifts: ScheduledShift[]; people: SchedulePerson[] }>({ loading: true, setup: false, shifts: [], people: [] });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reload = useCallback(async () => {
    try {
      const supabase = createClient();
      const [w, p] = await Promise.all([
        supabase.rpc("schedule_week", { p_org: orgId, p_from: from, p_to: to }),
        manager ? supabase.rpc("schedule_people", { p_org: orgId }) : Promise.resolve({ data: [], error: null }),
      ]);
      if (!alive.current) return;
      if (w.error) return setState((x) => ({ ...x, loading: false, setup: /schedule_week|schema cache|does not exist/i.test(w.error!.message) }));
      setState({ loading: false, setup: false, shifts: ((w.data ?? []) as unknown as ScheduledShift[]), people: ((p.data ?? []) as unknown as SchedulePerson[]) });
    } catch { if (alive.current) setState((x) => ({ ...x, loading: false })); }
  }, [orgId, from, to, manager]);
  useEffect(() => { setState((x) => ({ ...x, loading: true })); void reload(); }, [reload]);
  return { ...state, reload };
}
