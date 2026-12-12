"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CLIENT_COLS, type Job, type JobClient } from "@/lib/jobs/jobs";
import { ASSET_COLS, type JobAsset } from "@/lib/jobs/assets";
import { PLAN_COLS, type JobPlan } from "@/lib/jobs/plans";
import { FIELD_COLS, type JobField } from "@/lib/jobs/fields";

/** The jobs of a stretch of days (a manager gets all, anyone else their own). Without the migration `setup` is true. */
export function useJobs(orgId: string, from: string, to: string) {
  const [state, setState] = useState<{ loading: boolean; setup: boolean; jobs: Job[] }>({ loading: true, setup: false, jobs: [] });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reload = useCallback(async () => {
    try {
      const r = await createClient().rpc("jobs_list", { p_org: orgId, p_from: from, p_to: to });
      if (!alive.current) return;
      if (r.error) return setState((x) => ({ ...x, loading: false, setup: /jobs_list|schema cache|does not exist/i.test(r.error!.message) }));
      setState({ loading: false, setup: false, jobs: (r.data ?? []) as unknown as Job[] });
    } catch { if (alive.current) setState((x) => ({ ...x, loading: false })); }
  }, [orgId, from, to]);
  useEffect(() => { setState((x) => ({ ...x, loading: true })); void reload(); }, [reload]);
  return { ...state, reload };
}

/** The clients of a business (managers only; the rest of the business reads none directly). */
export function useClients(orgId: string, enabled: boolean) {
  const [state, setState] = useState<{ loading: boolean; clients: JobClient[] }>({ loading: enabled, clients: [] });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reload = useCallback(async () => {
    if (!enabled) return setState({ loading: false, clients: [] });
    try {
      const r = await createClient().from("job_clients").select(CLIENT_COLS).eq("org_id", orgId).order("name").limit(1000);
      if (!alive.current) return;
      setState({ loading: false, clients: (r.data ?? []) as unknown as JobClient[] });
    } catch { if (alive.current) setState((x) => ({ ...x, loading: false })); }
  }, [orgId, enabled]);
  useEffect(() => { void reload(); }, [reload]);
  return { ...state, reload };
}

/** Who a job can be given to (managers only): the people on the schedule who are not view only. */
export function usePeople(orgId: string, enabled: boolean) {
  const [people, setPeople] = useState<{ member_id: string; who: string }[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void createClient().rpc("schedule_people", { p_org: orgId }).then((r) => { if (live) setPeople((r.data ?? []) as unknown as { member_id: string; who: string }[]); });
    return () => { live = false; };
  }, [orgId, enabled]);
  return people;
}

/** The form fields of a business (everyone in it can read them; managers change them). */
export function useFields(orgId: string) {
  const [state, setState] = useState<{ loading: boolean; fields: JobField[] }>({ loading: true, fields: [] });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reload = useCallback(async () => {
    try {
      const r = await createClient().from("job_fields").select(FIELD_COLS).eq("org_id", orgId).order("sort").order("created_at").limit(200);
      if (alive.current) setState({ loading: false, fields: (r.data ?? []) as unknown as JobField[] });
    } catch { if (alive.current) setState((x) => ({ ...x, loading: false })); }
  }, [orgId]);
  useEffect(() => { void reload(); }, [reload]);
  return { ...state, reload };
}

/** The things a business services for its clients (managers only). Empty until migration_jobs_8 has been run. */
export function useAssets(orgId: string, enabled: boolean) {
  const [assets, setAssets] = useState<JobAsset[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reload = useCallback(async () => {
    if (!enabled) return setAssets([]);
    try {
      const r = await createClient().from("job_assets").select(ASSET_COLS).eq("org_id", orgId).order("label").limit(2000);
      if (alive.current) setAssets(r.error ? [] : ((r.data ?? []) as unknown as JobAsset[]));
    } catch { /* a missing table reads as no assets */ }
  }, [orgId, enabled]);
  useEffect(() => { void reload(); }, [reload]);
  return { assets, reload };
}

/** The repeating visits of a business (managers only). Making the upcoming visits is done once when the list opens. */
export function usePlans(orgId: string, enabled: boolean, makeVisits: boolean, onMade?: () => void) {
  const [plans, setPlans] = useState<JobPlan[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reload = useCallback(async () => {
    if (!enabled) return setPlans([]);
    try {
      const r = await createClient().from("job_plans").select(PLAN_COLS).eq("org_id", orgId).eq("active", true).order("start_time").limit(1000);
      if (alive.current) setPlans(r.error ? [] : ((r.data ?? []) as unknown as JobPlan[]));
    } catch { /* a missing table reads as no plans */ }
  }, [orgId, enabled]);
  useEffect(() => { void reload(); }, [reload]);
  const filled = useRef(false);
  useEffect(() => {
    if (!enabled || !makeVisits || filled.current) return;
    filled.current = true;
    void createClient().rpc("jobs_plan_fill", { p_org: orgId }).then((r) => { if (!r.error && typeof r.data === "number" && r.data > 0) onMade?.(); });
  }, [orgId, enabled, makeVisits, onMade]);
  return { plans, reload };
}
