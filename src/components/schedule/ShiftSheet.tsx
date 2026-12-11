"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { ToggleChip } from "@/components/ui/chip";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/holidays/format";
import { OFF_LABEL, SHIFT_KINDS, clashWith, shiftRow, validateShift, weekDays, hhmm, type OffKind, type ShiftKind } from "@/lib/schedule/shifts";
import { scheduleMessage, type ScheduledShift, type SchedulePerson } from "@/lib/schedule/use-schedule";
import { KIND_UI } from "@/components/schedule/shift-ui";

const DAY3 = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Add or change one shift. Adding can repeat it on several days of the week. Refuses a day the person is off, and a clash with another shift of theirs. */
export function ShiftSheet({ orgId, userId, people, shifts, off, weekStartDate, shift, date, memberId, onClose, onSaved }: {
  orgId: string; userId: string | null; people: SchedulePerson[]; shifts: ScheduledShift[]; off: Map<string, Map<string, OffKind>>; weekStartDate: string;
  shift?: ScheduledShift; date: string; memberId?: string; onClose: () => void; onSaved: (note: string) => void;
}) {
  const confirm = useConfirm();
  const [who, setWho] = useState(shift?.member_id ?? memberId ?? people[0]?.member_id ?? "");
  const [kind, setKind] = useState<ShiftKind>(shift?.kind ?? "office");
  const [start, setStart] = useState(shift ? hhmm(shift.start_time) : "08:00");
  const [end, setEnd] = useState(shift ? hhmm(shift.end_time) : "16:00");
  const [place, setPlace] = useState(shift?.place ?? "");
  const [address, setAddress] = useState(shift?.address ?? "");
  const [notes, setNotes] = useState(shift?.notes ?? "");
  const [day, setDay] = useState(date);
  const [repeat, setRepeat] = useState<string[]>([date]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const week = weekDays(weekStartDate);
  const k = SHIFT_KINDS.find((x) => x.id === kind)!;
  const name = people.find((p) => p.member_id === who)?.who ?? "This person";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const dates = shift ? [day] : [...new Set(repeat)].sort();
    if (!dates.length) return setError("Pick at least one day.");
    const input = { member_id: who, shift_date: dates[0], start_time: start, end_time: end, kind, place, address, notes };
    const bad = validateShift(input);
    if (bad) return setError(bad);
    for (const d of dates) {
      const reason = off.get(who)?.get(d);
      if (reason) return setError(`${name} is off on ${shortDate(d)} (${OFF_LABEL[reason].toLowerCase()}). Choose another day or person.`);
      if (clashWith(shifts, { ...input, shift_date: d }, shift?.id)) return setError(`${name} already has a shift at that time on ${shortDate(d)}.`);
    }
    setBusy(true); setError(null);
    const supabase = createClient();
    const row = shiftRow(input);
    const r = shift
      ? await supabase.from("schedule_shifts").update({ ...row, shift_date: day, published: shift.published }).eq("id", shift.id)
      : await supabase.from("schedule_shifts").insert(dates.map((d) => ({ ...row, shift_date: d, org_id: orgId, created_by: userId, published: false })));
    setBusy(false);
    if (r.error) return setError(scheduleMessage(r.error.message));
    onSaved(shift ? "Shift saved." : dates.length === 1 ? "Shift added as a draft." : `${dates.length} shifts added as drafts.`);
  }

  async function remove() {
    if (!shift) return;
    const yes = await confirm({ title: "Delete this shift?", message: `${shift.who}, ${shortDate(shift.shift_date)}.`, confirmLabel: "Delete shift", destructive: true });
    if (!yes) return;
    setBusy(true); setError(null);
    const r = await createClient().from("schedule_shifts").delete().eq("id", shift.id);
    setBusy(false);
    if (r.error) return setError(scheduleMessage(r.error.message));
    onSaved("Shift deleted.");
  }

  return (
    <BottomSheet title={shift ? "Change shift" : "Add a shift"} onClose={onClose} testId="shift-sheet" tall>
      <form onSubmit={save} className="space-y-3" data-testid="shift-form">
        <Msg error={error} testId="shift" />
        <Field id="sh-who" label="Who works"><Select id="sh-who" value={who} onChange={(e) => setWho(e.target.value)} className="h-12" data-testid="sh-who">{people.map((p) => <option key={p.member_id} value={p.member_id}>{p.who}</option>)}</Select></Field>
        <Tabs label="Where" semantics="group" size="md" fullWidth value={kind} onChange={(v) => setKind(v as ShiftKind)} testIdPrefix="sh-kind" options={SHIFT_KINDS.map((x) => ({ id: x.id, label: x.label, icon: KIND_UI[x.id].Icon }))} />
        <p className="-mt-1 text-xs text-muted-foreground">{k.hint}</p>
        {shift ? (
          <Field id="sh-date" label="Date"><Input id="sh-date" type="date" value={day} onChange={(e) => setDay(e.target.value)} className="h-12" data-testid="sh-date" /></Field>
        ) : (
          <div role="group" aria-label="Days">
            <p className="mb-1 text-xs text-muted-foreground">Days this week</p>
            <div className="grid grid-cols-7 gap-1">
              {week.map((d, i) => (
                <ToggleChip key={d} on={repeat.includes(d)} onClick={() => setRepeat((r) => (r.includes(d) ? r.filter((x) => x !== d) : [...r, d]))} className="min-h-12 flex-col gap-0 rounded-xl px-0 text-xs" data-testid={`sh-day-${i}`}>
                  <span>{DAY3[i]}</span><b className="text-sm">{Number(d.slice(8))}</b>
                </ToggleChip>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field id="sh-start" label="Starts"><Input id="sh-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="h-12" data-testid="sh-start" /></Field>
          <Field id="sh-end" label="Ends"><Input id="sh-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="h-12" data-testid="sh-end" /></Field>
        </div>
        <Field id="sh-place" label={k.placeLabel}><Input id="sh-place" value={place} maxLength={120} onChange={(e) => setPlace(e.target.value)} className="h-12" data-testid="sh-place" /></Field>
        {kind === "site" && <Field id="sh-address" label="Address or map link (optional)"><Input id="sh-address" value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} className="h-12" data-testid="sh-address" /></Field>}
        <Field id="sh-notes" label="Note (optional)"><Input id="sh-notes" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} className="h-12" placeholder="Bring safety boots" data-testid="sh-notes" /></Field>
        <div className="flex gap-2 pt-1">
          {shift && <Button type="button" variant="dangerOutline" className="h-11" disabled={busy} onClick={() => void remove()} data-testid="sh-delete">Delete</Button>}
          <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="sh-save">{shift ? "Save changes" : "Add shift"}</Button>
        </div>
      </form>
    </BottomSheet>
  );
}
