"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { leaveCode } from "@/lib/leave/errors";
import { balanceOf, type LedgerLine } from "@/lib/leave/allowance";
import type { Role } from "@/lib/leave/permissions";
import { FEATURES, FREE_PLACES, featuresFrom, placesFrom, placesLimit, placesUsed, resolveFeatures, type FeatureKey, type PlanRow } from "@/lib/leave/plan";
import { NO_PLAN, type MyBusinessPlan } from "@/lib/leave/business-plans";
import { todayISO } from "@/lib/utils";
import type { DayPart } from "@/lib/leave/days";
import { waitingNeed, type RequestStatus } from "@/lib/leave/request-list";

export type OrgRow = { id: string; owner_id: string; name: string; country: string; timezone: string; approval_mode: "approvers" | "self" | "mixed"; default_days: number; carry_limit: number | null; carry_all?: boolean; notify_push: boolean; notify_email: boolean; logo?: string | null; hr_sections?: string[]; /** the kind of work (ac, pool...), which picks the job types */ trade?: string | null; contact_phone?: string | null; contact_email?: string | null; contact_address?: string | null; /** how clients pay, printed on invoices */ pay_instructions?: string | null; currency?: string; /** email the report to the client when a job is finished */ report_auto_email?: boolean; /** a line at the end of every report */ report_note?: string | null };
export type MemberRow = {
  id: string; org_id: string; user_id: string | null; email: string; role: Role; can_approve: boolean; can_export: boolean; approves_own: boolean; on_schedule: boolean;
  approver_id: string | null; start_date: string; days_per_year: number | null; status: "invited" | "joined" | "removed"; invite_expires_at: string; joined_at: string | null; extra_days?: number; extra_from?: number | null;
  first_name?: string | null; last_name?: string | null; company_number?: string | null;
  /** The custom role this person was given, if any (their built-in role and extras follow it) */
  role_id?: string | null;
  /** "link": no account, uses a private link and a code app. Missing until migration_leave_18.sql has run. */
  access?: "account" | "link"; link_state?: "unopened" | "active" | "locked" | null;
  /** The name on their own profile, when they have joined and set one; it comes before the name HR typed */
  profile_first?: string | null; profile_last?: string | null;
};
/** A role the owner or HR made: a name on top of a built-in role, with the extras it carries */
export type RoleRow = { id: string; name: string; base: Role; can_approve: boolean; can_export: boolean; approves_own: boolean; /** One of the four roles every business starts with: its permissions are fixed, its name and starting extras can change */ builtin?: boolean };
export type HolidayRow = { id: string; holiday_date: string; name: string; region: string | null; source: string };
/** deducts false: the company absorbs the closure, so no days are taken from anyone */
export type ClosedRow = { id: string; closed_date: string; part: "full" | "am" | "pm"; name: string; deducts: boolean };
export type RequestRow = { id: string; member_id: string; from_date: string; from_part: "full" | "am" | "pm"; to_date: string; to_part: "full" | "am" | "pm"; /** the days in between the first and last day */ mid_part: "full" | "am" | "pm"; days: number; status: "pending" | "approved" | "declined" | "cancelled"; note: string | null; decided_by: string | null; decision_note: string | null; entered_by: string | null; created_at: string; /** the approved request this one would replace (a move), until it is answered */ moves_request?: string | null };
export const REQUEST_COLS = "id, member_id, from_date, from_part, to_date, to_part, mid_part, days, status, note, decided_by, decision_note, entered_by, created_at, moves_request";
export type SickRow = { id: string; member_id: string; from_date: string; from_part: "full" | "am" | "pm"; to_date: string; to_part: "full" | "am" | "pm"; days: number; status: "reported" | "confirmed" | "dismissed" | "cancelled"; note: string | null; created_at: string };
export const SICK_COLS = "id, member_id, from_date, from_part, to_date, to_part, days, status, note, created_at";
export type NoticeRule = { id: string; event: string; role: "approver" | "hr" | "owner" | null; member_id: string | null };

export const ORG_COLS = "id, owner_id, name, country, timezone, approval_mode, default_days, carry_limit, carry_all, notify_push, notify_email, hr_sections, logo, trade, contact_phone, contact_email, contact_address, pay_instructions, currency, report_auto_email, report_note";
export const MEMBER_COLS = "id, org_id, user_id, email, role, can_approve, can_export, approves_own, on_schedule, approver_id, start_date, days_per_year, status, invite_expires_at, joined_at, extra_days, extra_from, first_name, last_name, company_number, role_id";

export const MEMBER_COLS_LINK = `${MEMBER_COLS}, access, link_state`;
/** The people of a business. Asks for the link columns too; before migration_leave_18.sql has run that fails, so it asks again without them. */
async function loadMembers(supabase: ReturnType<typeof createClient>, orgId: string) {
  const ask = (cols: string) => supabase.from("leave_members").select(cols).eq("org_id", orgId).neq("status", "removed").order("created_at", { ascending: true }).limit(500);
  const r = await ask(MEMBER_COLS_LINK);
  return r.error ? ask(MEMBER_COLS) : r;
}

let claimed: Promise<unknown> | null = null;
/** Links the signed-in person to invites sent to their email. Asked once per page load. */
export const claimInvites = () => (claimed ??= Promise.resolve(createClient().rpc("leave_claim_invites")).catch(() => null));

const jobsRun = new Set<string>();
/** Asks the database to add what is due for this business, once per page load. Older databases without the function just skip it. */
async function runJobs(orgId: string) {
  if (jobsRun.has(orgId)) return;
  jobsRun.add(orgId);
  try { await createClient().rpc("leave_run_jobs", { p_org: orgId }); } catch { /* not set up yet */ }
}

/** The next vacation you have booked, as dates and days */
export type NextOff = { from: string; to: string; days: number; /** how much of the first and last day, and the days between */ from_part?: DayPart; to_part?: DayPart };
export type MyOrg = { org: OrgRow; me: MemberRow; left: number | null; /** days used this year (taken and company closed) and the year's total, for the balance bar */ used: number | null; total: number | null; next: NextOff | null; plan: PlanRow | null; waiting: number; /** days of your own requests waiting for an answer (a waiting move counts only what it adds) */ pending: number };

/** The businesses the signed-in person belongs to, with their days left this year. `setup` is true when the migration has not been run. */
export function useMyOrgs() {
  const [state, setState] = useState<{ loading: boolean; setup: boolean; orgs: MyOrg[] }>({ loading: true, setup: false, orgs: [] });
  const reload = useCallback(async () => {
    try {
      const supabase = createClient();
      await claimInvites();
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user.id;
      if (!uid) return setState({ loading: false, setup: false, orgs: [] });
      const mine = await supabase.from("leave_members").select(MEMBER_COLS).eq("user_id", uid).eq("status", "joined").limit(50);
      if (mine.error) return setState({ loading: false, setup: leaveCode(mine.error.message) === "setup", orgs: [] });
      const members = (mine.data ?? []) as unknown as MemberRow[];
      if (!members.length) return setState({ loading: false, setup: false, orgs: [] });
      const ids = members.map((m) => m.org_id);
      const year = Number(todayISO().slice(0, 4));
      const today = todayISO();
      const [orgs, plans, ledger, booked, prof, waitingRows] = await Promise.all([
        supabase.from("leave_orgs").select(ORG_COLS).in("id", ids),
        supabase.from("leave_org_plans").select("org_id, plan, tier, seat_limit, source, ends_on").in("org_id", ids),
        supabase.from("leave_ledger").select("member_id, kind, days").in("member_id", members.map((m) => m.id)).eq("year", year).limit(2000),
        supabase.from("leave_requests").select("member_id, from_date, from_part, to_date, to_part, days").in("member_id", members.map((m) => m.id)).eq("status", "approved").gte("to_date", today).order("from_date", { ascending: true }).limit(200),
        supabase.from("profiles").select("first_name, last_name").eq("id", uid).maybeSingle(),
        supabase.from("leave_requests").select("id, member_id, status, days, moves_request").in("member_id", members.map((m) => m.id)).eq("status", "pending").limit(200),
      ]);
      const waitingList = (waitingRows.data ?? []) as unknown as { id: string; member_id: string; status: RequestStatus; days: number; moves_request: string | null }[];
      const moveIds = waitingList.map((r) => r.moves_request).filter((x): x is string => !!x);
      const originals = moveIds.length ? (((await supabase.from("leave_requests").select("id, member_id, status, days, moves_request").in("id", moveIds)).data ?? []) as unknown as typeof waitingList) : [];
      const waitingAll = [...waitingList, ...originals];
      const own = (prof.data ?? {}) as { first_name?: string | null; last_name?: string | null };
      const bookedRows = (booked.data ?? []) as unknown as { member_id: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; days: number }[];
      const orgRows = (orgs.data ?? []) as unknown as OrgRow[];
      const planRows = (plans.data ?? []) as unknown as (PlanRow & { org_id: string })[];
      const lines = (ledger.data ?? []) as unknown as (LedgerLine & { member_id: string })[];
      const decides = members.filter((m) => m.role === "owner" || m.role === "approver" || m.can_approve);
      const waits = new Map<string, number>(await Promise.all(decides.map(async (m) => [m.org_id, Number((await supabase.rpc("leave_waiting", { p_org: m.org_id })).data ?? 0)] as const)));
      const out: MyOrg[] = members.flatMap((me) => {
        const org = orgRows.find((o) => o.id === me.org_id);
        if (!org) return [];
        const mine = lines.filter((l) => l.member_id === me.id).map((l) => ({ kind: l.kind, days: Number(l.days) }));
        const b = me.on_schedule && me.role !== "view" ? balanceOf(mine) : null;
        const nx = bookedRows.find((r) => r.member_id === me.id);
        return [{ org, me: { ...me, profile_first: own.first_name ?? null, profile_last: own.last_name ?? null }, left: b ? b.left : null, used: b ? b.taken + b.closed : null, total: b ? b.left + b.taken + b.closed : null, next: nx ? { from: nx.from_date, to: nx.to_date, days: Number(nx.days), from_part: nx.from_part, to_part: nx.to_part } : null, pending: waitingNeed(waitingAll, me.id), plan: planRows.find((p) => p.org_id === org.id) ?? null, waiting: waits.get(org.id) ?? 0 }];
      });
      setState({ loading: false, setup: false, orgs: out.sort((a, b) => a.org.name.localeCompare(b.org.name)) });
    } catch { setState({ loading: false, setup: false, orgs: [] }); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { ...state, reload };
}

export type OrgState = {
  loading: boolean; setup: boolean; missing: boolean; today: string; org: OrgRow | null; me: MemberRow | null; members: MemberRow[]; holidays: HolidayRow[]; closed: ClosedRow[]; rules: NoticeRule[]; roles: RoleRow[];
  plan: PlanRow | null; features: Record<FeatureKey, boolean>; requests: RequestRow[]; waiting: number; sick: SickRow[]; sickWaiting: number; mine: LedgerLine[]; /** every person's lines for this year (owner and HR get everyone's, others their own) */ ledger: (LedgerLine & { member_id: string })[]; used: number; limit: number; allowance: Map<string, number>; carried: Map<string, number>; reload: () => Promise<void>;
};
const NO_FEATURES: Record<FeatureKey, boolean> = { export: false, ai_scans: false, self_approve: false, audit_full: false, schedule_tools: false, jobs_unlimited: false, invoicing: false, booking: false, routes: false, reports: false };

/** Everything one business page needs. People, notices and balances come back only for the owner and HR; the database decides. */
export function useLeaveOrg(orgId: string): OrgState {
  const [today] = useState(() => todayISO());
  const [s, setS] = useState<Omit<OrgState, "reload">>({
    loading: true, setup: false, missing: false, today, org: null, me: null, members: [], holidays: [], closed: [], rules: [], roles: [], plan: null, features: NO_FEATURES, requests: [], waiting: 0, sick: [], sickWaiting: 0, mine: [], ledger: [], used: 0, limit: FREE_PLACES, allowance: new Map(), carried: new Map(),
  });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reload = useCallback(async () => {
    try {
      const supabase = createClient();
      await claimInvites();
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user.id;
      const year = Number(today.slice(0, 4));
      await runJobs(orgId); // adds what is due (closed days, new year, bonus); harmless to repeat
      const [org, members, holidays, closed, rules, plan, over, free, ledger, reqs, wait, sickRows, sickWait, roleRows, names, now] = await Promise.all([
        supabase.from("leave_orgs").select(ORG_COLS).eq("id", orgId).maybeSingle(),
        loadMembers(supabase, orgId),
        supabase.from("leave_holidays").select("id, holiday_date, name, region, source").eq("org_id", orgId).gte("holiday_date", `${year}-01-01`).order("holiday_date", { ascending: true }).limit(800),
        supabase.from("leave_closed_days").select("id, closed_date, part, name, deducts").eq("org_id", orgId).gte("closed_date", `${year}-01-01`).order("closed_date", { ascending: true }).limit(400),
        supabase.from("leave_notify_rules").select("id, event, role, member_id").eq("org_id", orgId).limit(200),
        supabase.from("leave_org_plans").select("plan, tier, seat_limit, source, ends_on").eq("org_id", orgId).maybeSingle(),
        supabase.from("leave_org_features").select("feature, enabled").eq("org_id", orgId),
        supabase.from("leave_settings").select("free_places").eq("id", 1).maybeSingle(),
        supabase.from("leave_ledger").select("member_id, kind, days").eq("org_id", orgId).eq("year", year).limit(3000),
        supabase.from("leave_requests").select(REQUEST_COLS).eq("org_id", orgId).order("from_date", { ascending: false }).limit(600),
        supabase.rpc("leave_waiting", { p_org: orgId }),
        supabase.from("leave_sick").select(SICK_COLS).eq("org_id", orgId).order("from_date", { ascending: false }).limit(600),
        supabase.rpc("leave_sick_waiting", { p_org: orgId }),
        supabase.from("leave_roles").select("id, name, base, can_approve, can_export, approves_own, builtin").eq("org_id", orgId).order("name", { ascending: true }).limit(100),
        supabase.rpc("leave_member_names", { p_org: orgId }), // an error here (SQL not run yet) just means no profile names
        supabase.rpc("leave_features", { p_org: orgId }), // what the database says this business can use; an error (SQL not run yet) falls back to working it out here
      ]);
      if (!alive.current) return;
      if (org.error) return setS((p) => ({ ...p, loading: false, setup: leaveCode(org.error!.message) === "setup" }));
      const o = org.data as unknown as OrgRow | null;
      const profile = new Map(((names.data ?? []) as { member_id: string; first_name: string | null; last_name: string | null }[]).map((n) => [n.member_id, n]));
      const list = ((members.data ?? []) as unknown as MemberRow[]).map((m) => ({ ...m, profile_first: profile.get(m.id)?.first_name ?? null, profile_last: profile.get(m.id)?.last_name ?? null }));
      const pl = (plan.data as unknown as PlanRow | null) ?? null;
      let live = now.error ? null : (now.data as Record<string, unknown> | null);
      if (!live && uid && o && o.owner_id === uid) {
        // The database's answer is not available (the function is not there yet): an admin who owns the business has everything, as the database rule says
        const prof = await supabase.from("profiles").select("role").eq("id", uid).maybeSingle();
        if ((prof.data as { role?: string } | null)?.role === "admin") live = { ...Object.fromEntries(FEATURES.map((f) => [f.key, true])), _places: 1000 };
      }
      const freePlaces = Number((free.data as { free_places?: number } | null)?.free_places ?? FREE_PLACES);
      const allowance = new Map<string, number>(), carried = new Map<string, number>();
      const lines = (ledger.data ?? []) as unknown as { member_id: string; kind: LedgerLine["kind"]; days: number }[];
      for (const l of lines) { if (l.kind === "allowance") allowance.set(l.member_id, Number(l.days)); else if (l.kind === "carry") carried.set(l.member_id, Number(l.days)); }
      const me = list.find((m) => m.user_id === uid && m.status === "joined") ?? null;
      const mine = me ? lines.filter((l) => l.member_id === me.id).map((l) => ({ kind: l.kind, days: Number(l.days) })) : [];
      setS({
        loading: false, setup: false, missing: !o || !me, today, org: o, me, members: list,
        holidays: ((holidays.data ?? []) as unknown as HolidayRow[]), closed: ((closed.data ?? []) as unknown as ClosedRow[]), rules: ((rules.data ?? []) as unknown as NoticeRule[]), roles: ((roleRows.data ?? []) as unknown as RoleRow[]),
        plan: pl, requests: ((reqs.data ?? []) as unknown as RequestRow[]).map((r) => ({ ...r, days: Number(r.days) })), waiting: Number(wait.data ?? 0), sick: ((sickRows.data ?? []) as unknown as SickRow[]).map((r) => ({ ...r, days: Number(r.days) })), sickWaiting: Number(sickWait.data ?? 0), mine, ledger: lines.map((l) => ({ member_id: l.member_id, kind: l.kind, days: Number(l.days) })), features: featuresFrom(live, resolveFeatures(pl, (over.data ?? []) as unknown as { feature: FeatureKey; enabled: boolean }[], today)),
        used: placesUsed(list, new Date()), limit: placesFrom(live, placesLimit(pl, freePlaces, today)), allowance, carried,
      });
    } catch { if (alive.current) setS((p) => ({ ...p, loading: false })); }
  }, [orgId, today]);
  useEffect(() => { void reload(); }, [reload]);
  return { ...s, reload };
}

/** What the signed-in owner has bought: how many businesses they may own, and which are read only because a plan ended. Without the migration this is the free plan. */
export function useMyBusinessPlan() {
  const [state, setState] = useState<{ loading: boolean; plan: MyBusinessPlan }>({ loading: true, plan: NO_PLAN });
  const reload = useCallback(async () => {
    try {
      const { data, error } = await createClient().rpc("leave_my_plan");
      if (error || !data) return setState({ loading: false, plan: NO_PLAN });
      const j = data as Partial<MyBusinessPlan>;
      setState({ loading: false, plan: { ...NO_PLAN, ...j, locked: Array.isArray(j.locked) ? j.locked : [] } });
    } catch { setState({ loading: false, plan: NO_PLAN }); }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}
