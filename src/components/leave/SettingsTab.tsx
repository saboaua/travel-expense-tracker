"use client";

import { useState } from "react";
import { Building2, CalendarDays, ListChecks, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SECTIONS, cleanSections, type SectionId } from "@/lib/leave/sections";
import { Field, Msg, Panel } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { LogoPanel } from "@/components/leave/LogoPanel";
import type { OrgState } from "@/lib/leave/use-leave";

const MODES = [
  { id: "approvers", label: "Approvers answer every request", paid: false },
  { id: "self", label: "Everyone approves their own requests", paid: true },
  { id: "mixed", label: "Mixed: set it per person", paid: true },
] as const;
const num = (v: string, max: number) => { if (v.trim() === "") return null; const n = Number(v.replace(",", ".")); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 2) / 2 : NaN; };

/** The business's name, how requests are approved, and the defaults for new people. */
export function SettingsTab({ s }: { s: OrgState }) {
  const org = s.org!;
  const [name, setName] = useState(org.name);
  const [mode, setMode] = useState<string>(org.approval_mode);
  const [days, setDays] = useState(String(org.default_days));
  const [limit, setLimit] = useState(org.carry_limit == null ? "" : String(org.carry_limit));
  const [carryAll, setCarryAll] = useState(org.carry_all !== false);
  const owner = s.me?.role === "owner";
  const [hr, setHr] = useState<SectionId[]>(cleanSections(org.hr_sections));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    const d = num(days, 100), c = num(limit, 100);
    if (!n) return setError("Enter a name for the business.");
    if (d == null || Number.isNaN(d)) return setError("Default days must be a number from 0 to 100.");
    if (c != null && Number.isNaN(c)) return setError("The carry-forward limit must be a number from 0 to 100, or empty for no limit.");
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().from("leave_orgs").update({ name: n.slice(0, 80), approval_mode: mode, default_days: d, carry_limit: c, carry_all: carryAll, ...(owner ? { hr_sections: hr } : {}) }).eq("id", org.id);
    setBusy(false);
    if (r.error) return setError(leaveMessage(leaveCode(r.error.message)));
    setNote("Saved.");
    await s.reload();
  }

  return (
    <div className="space-y-3">
    {owner && <LogoPanel s={s} />}
    <form onSubmit={save} className="space-y-3" data-testid="leave-settings">
      <Msg error={error} note={note} testId="settings" />
      <Panel icon={Building2} title="Business" hint="The name your people see">
        <Field id="ls-name" label="Name"><Input id="ls-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="ls-name" /></Field>
      </Panel>
      <Panel icon={ListChecks} title="How requests are approved" hint="Day counts and balance checks apply in every mode.">
        <Field id="ls-mode" label="Approval"><Select id="ls-mode" value={mode} onChange={(e) => setMode(e.target.value)} className="h-12" data-testid="ls-mode">{MODES.map((m) => <option key={m.id} value={m.id} disabled={m.paid && !s.features.self_approve && org.approval_mode !== m.id}>{m.label}{m.paid && !s.features.self_approve ? " (business plan)" : ""}</option>)}</Select></Field>
      </Panel>
      <Panel icon={CalendarDays} title="Days" hint="Used for new people. Each person's own days can be changed under Staff.">
        <div className="grid grid-cols-2 gap-2">
          <Field id="ls-days" label="Days a year"><Input id="ls-days" inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} className="h-12" data-testid="ls-days" /></Field>
          <Field id="ls-limit" label="Carry-forward limit"><Input id="ls-limit" inputMode="decimal" value={limit} placeholder="No limit" onChange={(e) => setLimit(e.target.value)} className="h-12" data-testid="ls-limit" /></Field>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 p-3">
          <span className="min-w-0 text-sm"><b className="block">Carry forward every unused day</b><span className="block text-xs text-muted-foreground">On: all unused days carry into the new year on 1 January, and the limit is only a mark and an alert in Overview. Off: only the limit carries over, the rest is lost.</span></span>
          <Switch checked={carryAll} onChange={setCarryAll} label="Carry forward every unused day" testId="ls-carry-all" />
        </div>
      </Panel>
      {owner && (
        <Panel icon={ShieldCheck} title="What HR can open" hint="You always have every part. Switch a part off and HR no longer sees it under Manage, and the database refuses what it would change." testId="ls-hr">
          <ul className="divide-y">
            {SECTIONS.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-1">
                <span className="min-w-0 flex-1"><b className="block text-sm">{p.label}</b><span className="block text-xs text-muted-foreground">{p.hint}</span></span>
                <Switch checked={hr.includes(p.id)} onChange={(v) => setHr((cur) => (v ? [...cur, p.id] : cur.filter((x) => x !== p.id)))} label={`HR can open ${p.label}`} testId={`ls-hr-${p.id}`} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="flex justify-end"><Button type="submit" className="h-12 w-full sm:w-auto sm:px-8" disabled={busy} data-testid="ls-save">Save settings</Button></div>
    </form>
    </div>
  );
}
