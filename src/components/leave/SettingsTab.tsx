"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field, Msg, Panel } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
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
    const r = await createClient().from("leave_orgs").update({ name: n.slice(0, 80), approval_mode: mode, default_days: d, carry_limit: c }).eq("id", org.id);
    setBusy(false);
    if (r.error) return setError(leaveMessage(leaveCode(r.error.message)));
    setNote("Saved.");
    await s.reload();
  }

  return (
    <form onSubmit={save} className="space-y-3" data-testid="leave-settings">
      <Msg error={error} note={note} testId="settings" />
      <Panel title="Business">
        <Field id="ls-name" label="Name"><Input id="ls-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="ls-name" /></Field>
      </Panel>
      <Panel title="How requests are approved" hint="Day counts and balance checks apply in every mode.">
        <Field id="ls-mode" label="Approval"><Select id="ls-mode" value={mode} onChange={(e) => setMode(e.target.value)} className="h-12" data-testid="ls-mode">{MODES.map((m) => <option key={m.id} value={m.id} disabled={m.paid && !s.features.self_approve && org.approval_mode !== m.id}>{m.label}{m.paid && !s.features.self_approve ? " (business plan)" : ""}</option>)}</Select></Field>
      </Panel>
      <Panel title="Days" hint="Used for new people. Each person's own days can be changed under People.">
        <div className="grid grid-cols-2 gap-2">
          <Field id="ls-days" label="Days a year"><Input id="ls-days" inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} className="h-12" data-testid="ls-days" /></Field>
          <Field id="ls-limit" label="Carry-forward limit"><Input id="ls-limit" inputMode="decimal" value={limit} placeholder="No limit" onChange={(e) => setLimit(e.target.value)} className="h-12" data-testid="ls-limit" /></Field>
        </div>
        <p className="text-xs text-muted-foreground">Unused days carry into the new year on 1 January. Leave the limit empty to carry them all.</p>
      </Panel>
      <Button type="submit" className="h-11 w-full" disabled={busy} data-testid="ls-save">Save settings</Button>
    </form>
  );
}
