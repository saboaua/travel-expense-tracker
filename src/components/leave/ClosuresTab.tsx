"use client";

import { useState } from "react";
import { CalendarOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field, Msg, Panel, RowAction } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/holidays/format";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { can } from "@/lib/leave/permissions";
import type { ClosedRow, OrgState } from "@/lib/leave/use-leave";

const PART_LABEL = { full: "Whole day", am: "Morning", pm: "Afternoon" } as const;

/** Company closed days: the whole business is closed, so the day comes off everyone's days once. Different from a public holiday, which never does. Everyone reads them; the owner and HR change them. */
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
  const [busy, setBusy] = useState(false);
  const fail = (m?: string) => setError(m && /duplicate|unique/i.test(m) ? "That day is already closed." : leaveMessage(leaveCode(m)));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return setError("Enter a name.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Pick a date.");
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().from("leave_closed_days").insert({ org_id: s.org!.id, closed_date: date, part, name: n.slice(0, 120) });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setName(""); setDate(""); setNote("Closed day added. It comes off everyone's days once.");
    await s.reload();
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
            <Button type="submit" variant="outline" className="h-11 w-full" disabled={busy} data-testid="lc-add">Add closed day</Button>
          </Panel>
        </form>
      )}
      {s.closed.length > 0 && (
        <SetupCard icon={CalendarOff} title="Closed days" help="Everyone's days go down once for each of these" end={<HeaderChip>{s.closed.length}</HeaderChip>} bodyClassName="space-y-0 px-4 py-0" data-testid="lc-list">
          <ul className="divide-y">
            {s.closed.map((r) => (
              <li key={r.id} className="flex min-h-12 items-center gap-2 py-1 text-sm" data-testid="lc-row">
                <span className="min-w-0 flex-1"><span className="block truncate">{r.name}</span><span className="block text-xs text-muted-foreground">{shortDate(r.closed_date)} · {PART_LABEL[r.part]}</span></span>
                {staff && <RowAction disabled={busy} onClick={() => void remove(r.id)} aria-label={`Remove ${r.name}`} data-testid="lc-remove">Remove</RowAction>}
              </li>
            ))}
          </ul>
        </SetupCard>
      )}
    </>
  );
}
