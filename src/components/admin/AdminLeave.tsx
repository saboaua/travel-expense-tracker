"use client";

import { useCallback, useEffect, useState } from "react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Briefcase, CalendarDays, ToggleRight, Users } from "lucide-react";
import { BackLink } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/setup-card";
import { AdminTitle } from "@/components/admin/AdminTitle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field, Msg, Panel } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { LEAVE_TOOLS, type LeaveToolId } from "@/lib/admin-tools";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { FEATURES, FREE_PLACES, isFeatureKey, type FeatureKey } from "@/lib/leave/plan";
import { todayISO } from "@/lib/utils";

type Org = { id: string; name: string; owner_id: string; used: number; limit: number };
type PlanForm = { plan: "free" | "paid"; tier: string; seats: string; ends: string };
type Choice = "plan" | "on" | "off";

/** Every business that uses vacation and sick leave: its plan, its places, and the features an admin switches on for it alone. */
/** Every feature left to the plan, taken from the one list so a new feature needs no change here. */
const allPlan = () => Object.fromEntries(FEATURES.map((f) => [f.key, "plan"])) as Record<FeatureKey, Choice>;

export function AdminLeave() {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [owners, setOwners] = useState<Map<string, string>>(new Map());
  const [sel, setSel] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [setup, setSetup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<PlanForm>({ plan: "free", tier: "", seats: "", ends: "" });
  const [choices, setChoices] = useState<Record<FeatureKey, Choice>>(allPlan());
  const [freePlaces, setFreePlaces] = useState(String(FREE_PLACES));
  const db = () => createClient();

  const load = useCallback(async () => {
    const supabase = createClient();
    const [o, f] = await Promise.all([
      supabase.from("leave_orgs").select("id, name, owner_id").order("name", { ascending: true }).limit(300),
      supabase.from("leave_settings").select("free_places").eq("id", 1).maybeSingle(),
    ]);
    if (o.error) { setSetup(leaveCode(o.error.message) === "setup"); setLoading(false); return; }
    const rows = (o.data ?? []) as { id: string; name: string; owner_id: string }[];
    const counts = await Promise.all(rows.map(async (r) => {
      const [u, l] = await Promise.all([supabase.rpc("leave_places_used", { p_org: r.id }), supabase.rpc("leave_places_limit", { p_org: r.id })]);
      return { ...r, used: Number(u.data ?? 0), limit: Number(l.data ?? FREE_PLACES) };
    }));
    const ids = [...new Set(rows.map((r) => r.owner_id))];
    const p = ids.length ? await supabase.from("profiles").select("id, email").in("id", ids) : { data: [] };
    setOwners(new Map(((p.data ?? []) as { id: string; email: string | null }[]).map((x) => [x.id, x.email ?? ""])));
    setOrgs(counts);
    setFreePlaces(String((f.data as { free_places?: number } | null)?.free_places ?? FREE_PLACES));
    setSel((cur) => cur || counts[0]?.id || "");
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!sel) return;
    let live = true;
    void (async () => {
      const supabase = createClient();
      const [p, f] = await Promise.all([
        supabase.from("leave_org_plans").select("plan, tier, seat_limit, ends_on").eq("org_id", sel).maybeSingle(),
        supabase.from("leave_org_features").select("feature, enabled").eq("org_id", sel),
      ]);
      if (!live) return;
      const row = p.data as { plan: "free" | "paid"; tier: string | null; seat_limit: number | null; ends_on: string | null } | null;
      setForm({ plan: row?.plan ?? "free", tier: row?.tier ?? "", seats: row?.seat_limit == null ? "" : String(row.seat_limit), ends: row?.ends_on ?? "" });
      const next: Record<FeatureKey, Choice> = allPlan();
      for (const r of (f.data ?? []) as { feature: string; enabled: boolean }[]) if (isFeatureKey(r.feature)) next[r.feature] = r.enabled ? "on" : "off";
      setChoices(next);
    })();
    return () => { live = false; };
  }, [sel]);

  const fail = (m?: string) => setError(leaveMessage(leaveCode(m)));
  async function savePlan() {
    const seats = form.seats.trim() === "" ? null : Number(form.seats);
    if (seats != null && (!Number.isInteger(seats) || seats < 1 || seats > 1000)) return setError("Places must be a whole number from 1 to 1000, or empty.");
    if (form.ends && !/^\d{4}-\d{2}-\d{2}$/.test(form.ends)) return setError("Pick an end date, or leave it empty for no end.");
    setBusy(true); setError(null); setNote(null);
    const r = await db().from("leave_org_plans").upsert({ org_id: sel, plan: form.plan, tier: form.tier.trim() || null, seat_limit: seats, source: "admin", ends_on: form.ends || null, updated_at: new Date().toISOString() }, { onConflict: "org_id" });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setNote("Plan saved. It is marked as an admin grant."); await load();
  }
  async function setFeature(key: FeatureKey, c: Choice) {
    setBusy(true); setError(null); setNote(null);
    const r = c === "plan" ? await db().from("leave_org_features").delete().eq("org_id", sel).eq("feature", key) : await db().from("leave_org_features").upsert({ org_id: sel, feature: key, enabled: c === "on", source: "admin" }, { onConflict: "org_id,feature" });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setChoices((p) => ({ ...p, [key]: c })); setNote("Saved.");
  }
  async function saveFree() {
    const n = Number(freePlaces);
    if (!Number.isInteger(n) || n < 1 || n > 1000) return setError("Free places must be a whole number from 1 to 1000.");
    setBusy(true); setError(null); setNote(null);
    const r = await db().from("leave_settings").update({ free_places: n }).eq("id", 1);
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setNote("Saved."); await load();
  }

  const org = orgs.find((o) => o.id === sel);
  const picker = (
    <Field id="al-org" label="Business">
      <Select id="al-org" value={sel} onChange={(e) => setSel(e.target.value)} className="h-12" data-testid="al-org">{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}{owners.get(o.owner_id) ? ` · ${owners.get(o.owner_id)}` : ""}</option>)}</Select>
    </Field>
  );
  const panels: Record<LeaveToolId, React.ReactNode> = {
    plans: (
      <Panel icon={Briefcase} title="Business plans" hint="A business starts free. Give it more places, or a paid plan with an end date. Admin grants are marked as such." testId="al-plans">
        {orgs.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="al-empty">No business has started yet.</p> : (
          <>
            <ul className="divide-y rounded-xl border text-sm" data-testid="al-list">
              {orgs.map((o) => <li key={o.id} className="flex items-center justify-between gap-2 px-3 py-2"><span className="min-w-0 truncate">{o.name}</span><span className="shrink-0 text-muted-foreground">{o.used} of {o.limit} places</span></li>)}
            </ul>
            {picker}
            {org && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Field id="al-plan" label="Plan"><Select id="al-plan" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value as PlanForm["plan"] })} className="h-12" data-testid="al-plan"><option value="free">Business Free</option><option value="paid">Business, paid</option></Select></Field>
                  <Field id="al-seats" label="Places on the schedule"><Input id="al-seats" inputMode="numeric" value={form.seats} placeholder={form.plan === "paid" ? "No limit" : `Free: ${freePlaces}`} onChange={(e) => setForm({ ...form, seats: e.target.value })} className="h-12" data-testid="al-seats" /></Field>
                  <Field id="al-tier" label="Tier name"><Input id="al-tier" value={form.tier} maxLength={40} onChange={(e) => setForm({ ...form, tier: e.target.value })} className="h-12" /></Field>
                  <Field id="al-ends" label="Ends on"><Input id="al-ends" type="date" min={todayISO()} value={form.ends} onChange={(e) => setForm({ ...form, ends: e.target.value })} className="h-12" data-testid="al-ends" /></Field>
                </div>
                <Button className="h-11 w-full" disabled={busy} onClick={() => void savePlan()} data-testid="al-save-plan">Save plan</Button>
              </>
            )}
          </>
        )}
      </Panel>
    ),
    features: (
      <Panel icon={ToggleRight} title="Feature switches" hint="Follow the plan, or force a feature on or off for this business only. A person can use export only when the business has it and they have the Can export extra." testId="al-features">
        {org ? (
          <>
            {orgs.length > 1 && picker}
            <ul className="divide-y rounded-xl border" data-testid="al-feature-list">
              {FEATURES.map((f) => (
                <li key={f.key} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1 text-sm"><b className="block">{f.label}</b><span className="block text-xs text-muted-foreground">{f.hint}</span></span>
                  <Select aria-label={`${f.label} for ${org.name}`} value={choices[f.key]} disabled={busy} onChange={(e) => void setFeature(f.key, e.target.value as Choice)} className="h-11 w-36" data-testid={`al-feature-${f.key}`}>
                    <option value="plan">Follow plan</option><option value="on">On</option><option value="off">Off</option>
                  </Select>
                </li>
              ))}
            </ul>
          </>
        ) : <p className="text-sm text-muted-foreground">Pick a business once one has started.</p>}
      </Panel>
    ),
    free: (
      <Panel icon={Users} title="Free plan limits" hint="Applies to every business on the free plan. A single business can be raised under Business plans." testId="al-free">
        <Field id="al-free" label="People on the schedule"><Input id="al-free" inputMode="numeric" value={freePlaces} onChange={(e) => setFreePlaces(e.target.value)} className="h-12" data-testid="al-free-input" /></Field>
        <p className="text-xs text-muted-foreground">View only people, and an owner who is not on the schedule, do not use a place.</p>
        <Button className="h-11 w-full" disabled={busy} onClick={() => void saveFree()} data-testid="al-save-free">Save</Button>
      </Panel>
    ),
  };

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-3 p-4 pb-28 md:p-8`}>
      <BackLink href="/admin/settings">Admin</BackLink>
      <AdminTitle title="Vacation & sick leave" sub="Plans, places and feature switches for each business." icon={CalendarDays} tone="people" chips={loading || setup ? undefined : <StatusChip soft>{orgs.length} business{orgs.length === 1 ? "" : "es"}</StatusChip>} />
      <Msg error={error} note={note} testId="al" />
      {setup && <Msg error={leaveMessage("setup")} testId="al-setup" />}
      {loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : !setup && LEAVE_TOOLS.map((t) => <div key={t.id} data-testid={`leave-tool-${t.id}`}>{panels[t.id]}</div>)}
    </div>
  );
}
