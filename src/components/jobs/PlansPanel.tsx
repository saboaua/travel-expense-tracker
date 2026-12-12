"use client";

import { useState } from "react";
import { Lock, Plus, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { assetKindOf, type JobAsset } from "@/lib/jobs/assets";
import { endAfter, jobsMessage, minutesBetween, type JobClient } from "@/lib/jobs/jobs";
import { EVERY, byWeekday, planWhen, validatePlan, type JobPlan, type PlanInput } from "@/lib/jobs/plans";
import { tradeOf } from "@/lib/jobs/trades";
import { hhmm } from "@/lib/schedule/shifts";
import { shortDate } from "@/lib/holidays/format";

const blank = (kind: string, day: string): PlanInput => ({ client_id: "", asset_id: "", kind, every_weeks: 1, start_date: day, end_date: "", start_time: "08:00", mins: 45, member_id: "", address: "", notes: "" });

/** Repeating visits (Business Pro): the weekly route as the owner thinks of it, by weekday. The visits themselves are made as normal jobs a few weeks ahead. */
export function PlansPanel({ orgId, trade, pro, today, clients, assets, people, plans, onChanged }: {
  orgId: string; trade: string | null; pro: boolean; today: string; clients: JobClient[]; assets: JobAsset[]; people: { member_id: string; who: string }[]; plans: JobPlan[]; onChanged: (note?: string) => void;
}) {
  const confirm = useConfirm();
  const types = tradeOf(trade)?.types ?? [];
  const [edit, setEdit] = useState<JobPlan | "new" | null>(null);
  const [v, setV] = useState<PlanInput>(blank(types[0]?.id ?? "", today));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameOf = (id: string) => clients.find((c) => c.id === id)?.name ?? "Client";
  const whoOf = (id: string | null) => people.find((p) => p.member_id === id)?.who ?? null;
  const assetsOf = assets.filter((a) => a.client_id === v.client_id && (!a.archived || a.id === v.asset_id));
  const set = (patch: Partial<PlanInput>) => setV((c) => ({ ...c, ...patch }));

  function open(p: JobPlan | "new") {
    setError(null);
    setV(p === "new" ? blank(types[0]?.id ?? "", today) : { client_id: p.client_id, asset_id: p.asset_id ?? "", kind: p.kind, every_weeks: p.every_weeks, start_date: p.start_date, end_date: p.end_date ?? "", start_time: hhmm(p.start_time), mins: minutesBetween(hhmm(p.start_time), hhmm(p.end_time)), member_id: p.assigned_member_id ?? "", address: p.address ?? "", notes: p.notes ?? "" });
    setEdit(p);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const bad = validatePlan(v);
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const r = await createClient().rpc("jobs_plan_save", { p_org: orgId, p_id: edit === "new" ? null : (edit as JobPlan).id, p_client: v.client_id, p_asset: v.asset_id || null, p_kind: v.kind, p_every_weeks: v.every_weeks, p_start_date: v.start_date, p_end_date: v.end_date || null, p_start: v.start_time, p_end: endAfter(v.start_time, v.mins), p_member: v.member_id || null, p_address: v.address, p_notes: v.notes });
    setBusy(false);
    if (r.error) return setError(/plan_feature/.test(r.error.message) ? "Repeating visits are part of Business Pro." : jobsMessage(r.error.message));
    setEdit(null); onChanged("Saved. The next visits are on your schedule.");
  }
  async function end(p: JobPlan) {
    const yes = await confirm({ title: "Stop this repeating visit?", message: `${nameOf(p.client_id)}, ${planWhen(p).toLowerCase()}. Upcoming visits nobody has started are removed. Visits already done stay.`, confirmLabel: "Stop repeating", destructive: true });
    if (!yes) return;
    setBusy(true); setError(null);
    const r = await createClient().rpc("jobs_plan_end", { p_plan: p.id });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    setEdit(null); onChanged("Stopped.");
  }

  if (!pro) {
    return (
      <EmptyState icon={Lock} tone="spend" title="Repeating visits are part of Business Pro" testId="plans-pro">
        Business Pro makes weekly and monthly visits for you, like a pool every Tuesday, and gives each person their route for the day.
      </EmptyState>
    );
  }
  const days = byWeekday(plans);
  return (
    <div className="space-y-3" data-testid="plans-panel">
      <Msg error={edit ? null : error} testId="plans" />
      <div className="flex items-center gap-2"><p className="min-w-0 flex-1 text-sm text-muted-foreground">Visits that come back by themselves. They appear on your schedule a few weeks ahead.</p><Button type="button" className="h-11 gap-2" onClick={() => open("new")} data-testid="plan-add"><Plus className="h-4 w-4" aria-hidden="true" />Add</Button></div>
      {days.length === 0 && <p className="rounded-xl bg-muted/50 p-3 text-center text-sm text-muted-foreground" data-testid="plans-empty">No repeating visits yet. Add the first one, like a pool every Tuesday.</p>}
      {days.map((d) => (
        <div key={d.day} className="space-y-2" data-testid="plans-day">
          <p className="text-sm font-bold">{d.name}</p>
          {d.plans.map((p) => (
            <Button key={p.id} type="button" variant="ghost" onClick={() => open(p)} className="h-auto w-full min-w-0 flex-col items-start gap-0.5 whitespace-normal rounded-xl border bg-card px-3 py-2.5 text-left font-normal md:h-auto" data-testid="plan-row">
              <span className="flex w-full items-center gap-2"><Repeat className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /><b className="min-w-0 flex-1 truncate text-[15px]">{nameOf(p.client_id)}</b><span className="text-sm tabular-nums">{hhmm(p.start_time)}</span></span>
              <span className="text-[13px] text-muted-foreground">{planWhen(p).split(",")[0]} · {whoOf(p.assigned_member_id) ?? "Not assigned yet"}{p.end_date ? ` · until ${shortDate(p.end_date)}` : ""}</span>
            </Button>
          ))}
        </div>
      ))}
      {edit && (
        <BottomSheet title={edit === "new" ? "Add a repeating visit" : "Change repeating visit"} onClose={() => setEdit(null)} testId="plan-sheet" tall>
          <form onSubmit={save} className="space-y-3" data-testid="plan-form">
            <Msg error={error} testId="plan" />
            <Field id="pl-client" label="Client"><Select id="pl-client" value={v.client_id} onChange={(e) => set({ client_id: e.target.value, asset_id: assets.filter((a) => a.client_id === e.target.value && !a.archived).length === 1 ? assets.find((a) => a.client_id === e.target.value && !a.archived)!.id : "" })} className="h-12" data-testid="pl-client"><option value="">Choose a client</option>{clients.filter((c) => !c.archived || c.id === v.client_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            {assetsOf.length > 0 && <Field id="pl-asset" label={assetKindOf(trade).noun}><Select id="pl-asset" value={v.asset_id} onChange={(e) => set({ asset_id: e.target.value })} className="h-12"><option value="">Not set</option>{assetsOf.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Select></Field>}
            <Tabs label="Type of visit" semantics="group" size="md" fullWidth value={v.kind} onChange={(k) => set({ kind: k, mins: types.find((t) => t.id === k)?.minutes ?? v.mins })} options={types.map((t) => ({ id: t.id, label: t.label }))} />
            <Field id="pl-every" label="How often"><Select id="pl-every" value={String(v.every_weeks)} onChange={(e) => set({ every_weeks: Number(e.target.value) })} className="h-12" data-testid="pl-every">{EVERY.map((x) => <option key={x.weeks} value={x.weeks}>{x.label}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field id="pl-start" label="First visit" className="min-w-0"><Input id="pl-start" type="date" value={v.start_date} onChange={(e) => set({ start_date: e.target.value })} className="h-12 w-full min-w-0 max-w-full appearance-none" data-testid="pl-start" /></Field>
              <Field id="pl-end" label="Until (optional)" className="min-w-0"><Input id="pl-end" type="date" value={v.end_date} onChange={(e) => set({ end_date: e.target.value })} className="h-12 w-full min-w-0 max-w-full appearance-none" /></Field>
              <Field id="pl-time" label="Starts" className="min-w-0"><Input id="pl-time" type="time" value={v.start_time} onChange={(e) => set({ start_time: e.target.value })} className="h-12 w-full min-w-0 max-w-full appearance-none" data-testid="pl-time" /></Field>
              <Field id="pl-mins" label="Minutes" className="min-w-0"><Input id="pl-mins" inputMode="numeric" value={String(v.mins)} onChange={(e) => set({ mins: Number(e.target.value.replace(/\D/g, "")) || 0 })} className="h-12" /></Field>
            </div>
            <Field id="pl-who" label="Who does it"><Select id="pl-who" value={v.member_id} onChange={(e) => set({ member_id: e.target.value })} className="h-12" data-testid="pl-who"><option value="">Not assigned yet</option>{people.map((p) => <option key={p.member_id} value={p.member_id}>{p.who}</option>)}</Select></Field>
            <Field id="pl-notes" label="Note (optional)"><Textarea id="pl-notes" value={v.notes} maxLength={500} onChange={(e) => set({ notes: e.target.value })} className="min-h-16" /></Field>
            <div className="flex gap-2 pt-1">
              {edit !== "new" && <Button type="button" variant="dangerOutline" className="h-11" disabled={busy} onClick={() => void end(edit)} data-testid="plan-end">Stop</Button>}
              <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => setEdit(null)}>Back</Button>
              <Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="plan-save">Save</Button>
            </div>
          </form>
        </BottomSheet>
      )}
    </div>
  );
}
