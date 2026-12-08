"use client";

import { useState } from "react";
import { Building2, CalendarMinus, CalendarOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Chip, Field, Msg, Panel, RowAction } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/holidays/format";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { can } from "@/lib/leave/permissions";
import type { ClosedRow, OrgState } from "@/lib/leave/use-leave";

/** The two ways to close: the days come off everyone's vacation, or the company absorbs them. */
function DeductsChoice({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return <Tabs label={label} semantics="group" size="md" fullWidth value={value ? "deducts" : "absorbs"} onChange={(v) => onChange(v === "deducts")} testIdPrefix="lc-deducts"
    options={[{ id: "deducts", label: "Takes days off everyone's vacation", icon: CalendarMinus, iconTone: "spend" }, { id: "absorbs", label: "Company absorbs it (no days are taken)", icon: Building2, iconTone: "travel" }]} />;
}

const PART_LABEL = { full: "Whole day", am: "Morning", pm: "Afternoon" } as const;

/** Company closed days: the whole business is closed. By default the day comes off everyone's days once; the company can absorb it instead, and then no days are taken. Different from a public holiday, which never does. Everyone reads them; the owner and HR change them. */
export function ClosuresTab({ s }: { s: OrgState }) {
  const staff = can(s.me!, "manage_calendar");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="space-y-3" data-testid="leave-closures">
      <Msg error={error} note={note} testId="closures" />
      <ClosedPanel s={s} staff={staff} setError={setError} setNote={setNote} />
    </div>
  );
}

type Shared = { s: OrgState; staff: boolean; setError: (m: string | null) => void; setNote: (m: string | null) => void };

function ClosedPanel({ s, staff, setError, setNote }: Shared) {
  const [date, setDate] = useState("");
  const [part, setPart] = useState<ClosedRow["part"]>("full");
  const [name, setName] = useState("");
  const [deducts, setDeducts] = useState(true);
  const [editing, setEditing] = useState<ClosedRow | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (m?: string) => setError(
    m && /duplicate|unique/i.test(m) ? "That day is already closed."
    : m && /row-level security|permission denied/i.test(m) ? "Closures are not turned on for HR. The owner can turn them on under Settings."
    : leaveCode(m) ? leaveMessage(leaveCode(m)) : `${leaveMessage(null)}${m ? ` (${m.slice(0, 160)})` : ""}`);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return setError("Enter a name.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Pick a date.");
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().from("leave_closed_days").insert({ org_id: s.org!.id, closed_date: date, part, name: n.slice(0, 120), deducts });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setName(""); setDate(""); setNote(deducts ? "Closed day added. It comes off everyone's days once." : "Closed day added. The company absorbs it, so no days are taken.");
    await s.reload();
  }
  async function save(r: ClosedRow, v: { name: string; part: ClosedRow["part"]; deducts: boolean }): Promise<string | null> {
    const n = v.name.replace(/\s+/g, " ").trim();
    if (!n) return "Enter a name.";
    const res = await createClient().from("leave_closed_days").update({ name: n.slice(0, 120), part: v.part, deducts: v.deducts }).eq("id", r.id);
    if (res.error) return /duplicate|unique/i.test(res.error.message) ? "That day is already closed for that part of the day." : leaveMessage(leaveCode(res.error.message));
    setEditing(null); setError(null); setNote(v.deducts ? "Saved. The day comes off everyone's days." : "Saved. The company absorbs it, and no days are taken.");
    await s.reload();
    return null;
  }
  async function remove(id: string) {
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().from("leave_closed_days").delete().eq("id", id);
    setBusy(false);
    if (r.error) return fail(r.error.message);
    await s.reload();
  }

  return (
    <>
      {staff && (
        <form onSubmit={add}>
          <Panel icon={CalendarOff} title="Add a closed day" hint="Days the whole business is closed. They come off everyone's days once, and a request that includes them does not count them again." testId="leave-closed-add">
            <div className="grid grid-cols-[1fr_150px] gap-2">
              <Field id="lc-name" label="Name"><Input id="lc-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="lc-name" /></Field>
              <Field id="lc-date" label="Date"><Input id="lc-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-12" data-testid="lc-date" /></Field>
            </div>
            <Field id="lc-part" label="Part of the day"><Select id="lc-part" value={part} onChange={(e) => setPart(e.target.value as ClosedRow["part"])} className="h-12" data-testid="lc-part">{(Object.keys(PART_LABEL) as ClosedRow["part"][]).map((p) => <option key={p} value={p}>{PART_LABEL[p]}</option>)}</Select></Field>
            <DeductsChoice label="What happens to everyone's days" value={deducts} onChange={setDeducts} />
            <Button type="submit" variant="outline" className="h-11 w-full" disabled={busy} data-testid="lc-add">Add closed day</Button>
          </Panel>
        </form>
      )}
      {s.closed.length > 0 && (
        <SetupCard icon={CalendarOff} title="Closed days" help="Deducted ones take a day off everyone once; the others cost no one a day" end={<HeaderChip>{s.closed.length}</HeaderChip>} bodyClassName="space-y-0 px-4 py-0" data-testid="lc-list">
          <ul className="divide-y">
            {s.closed.map((r) => (
              <li key={r.id} className="flex min-h-12 items-center gap-2 py-1 text-sm" data-testid="lc-row">
                <span className="min-w-0 flex-1"><span className="block truncate">{r.name}</span><span className="block text-xs text-muted-foreground">{shortDate(r.closed_date)} · {PART_LABEL[r.part]}</span></span>
                <Chip tone={r.deducts === false ? "good" : "plain"}>{r.deducts === false ? "Company absorbs" : "Deducted"}</Chip>
                {staff && <RowAction disabled={busy} onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`} data-testid="lc-edit">Edit</RowAction>}
                {staff && <RowAction disabled={busy} onClick={() => void remove(r.id)} aria-label={`Remove ${r.name}`} data-testid="lc-remove">Remove</RowAction>}
              </li>
            ))}
          </ul>
        </SetupCard>
      )}
      {editing && (
        <BottomSheet title="Change closed day" onClose={() => setEditing(null)} testId="lc-edit-sheet">
          <ClosedEditForm row={editing} onSave={(v) => save(editing, v)} onCancel={() => setEditing(null)} />
        </BottomSheet>
      )}
    </>
  );
}

/** Name, part of the day and what happens to everyone's days. The date stays: to move a closure, remove it and add it again. */
function ClosedEditForm({ row, onSave, onCancel }: { row: ClosedRow; onSave: (v: { name: string; part: ClosedRow["part"]; deducts: boolean }) => Promise<string | null>; onCancel: () => void }) {
  const [name, setName] = useState(row.name);
  const [part, setPart] = useState<ClosedRow["part"]>(row.part);
  const [deducts, setDeducts] = useState(row.deducts !== false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const err = await onSave({ name, part, deducts });
    setBusy(false);
    if (err) setError(err);
  }
  return (
    <form onSubmit={submit} className="space-y-3" data-testid="lc-edit-form">
      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" data-testid="lc-edit-error">{error}</p>}
      <p className="text-sm text-muted-foreground">{shortDate(row.closed_date)}</p>
      <Field id="lce-name" label="Name"><Input id="lce-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="lce-name" /></Field>
      <Field id="lce-part" label="Part of the day"><Select id="lce-part" value={part} onChange={(e) => setPart(e.target.value as ClosedRow["part"])} className="h-12" data-testid="lce-part">{(Object.keys(PART_LABEL) as ClosedRow["part"][]).map((p) => <option key={p} value={p}>{PART_LABEL[p]}</option>)}</Select></Field>
      <DeductsChoice label="What happens to everyone's days" value={deducts} onChange={setDeducts} />
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="lce-save">Save changes</Button>
      </div>
    </form>
  );
}
