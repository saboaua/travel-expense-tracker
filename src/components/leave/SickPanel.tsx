"use client";

import { useMemo, useState } from "react";
import { HeartPulse } from "lucide-react";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Chip, Field, Msg, Panel, RowAction } from "@/components/leave/parts";
import { useConfirm } from "@/components/ui/confirm";
import { fmtDays, isIsoDate, requestLines, totalHalves, validParts, type DayPart } from "@/lib/leave/days";
import { nameOf, rangeText } from "@/lib/leave/format";
import { can } from "@/lib/leave/permissions";
import { leaveMessage } from "@/lib/leave/errors";
import type { OrgState, SickRow } from "@/lib/leave/use-leave";

const WORD = { reported: "Waiting to be confirmed", confirmed: "Confirmed", dismissed: "Not confirmed", cancelled: "Taken back" } as const;
const TONE = { reported: "warn", confirmed: "good", dismissed: "plain", cancelled: "plain" } as const;
export const postSick = async (body: Record<string, unknown>): Promise<{ ok: true; status?: string } | { ok: false; error: string }> => {
  try {
    const r = await fetch("/api/leave/sick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as { error?: string; status?: string };
    return r.ok ? { ok: true, status: j.status } : { ok: false, error: j.error ?? leaveMessage(null) };
  } catch { return { ok: false, error: "Could not reach the server. Check your connection and try again." }; }
};

/** Report sick days. They never touch your vacation days. A day or half day counts; the owner, HR or your approver confirms it. */
export function SickPanel({ s }: { s: OrgState }) {
  const me = s.me!;
  const confirm = useConfirm();
  const others = can(me, "enter_sick_for_others");
  const [forId, setForId] = useState(me.id);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [fromPart, setFromPart] = useState<DayPart>("full");
  const [toPart, setToPart] = useState<DayPart>("full");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const own = forId === me.id;
  const single = !!from && (!to || to === from);
  const end = to || from;
  const holidays = useMemo(() => new Set(s.holidays.map((h) => h.holiday_date)), [s.holidays]);
  const closed = useMemo(() => new Map(s.closed.map((c) => [c.closed_date, c.part] as const)), [s.closed]);
  const ready = isIsoDate(from) && isIsoDate(end) && validParts(from, fromPart, end, single ? fromPart : toPart);
  const days = ready ? totalHalves(requestLines(from, fromPart, end, single ? fromPart : toPart, holidays, closed)) / 2 : 0;
  const people = s.members.filter((m) => m.status !== "removed" && m.on_schedule && m.role !== "view");
  const mine = s.sick.filter((r) => r.member_id === me.id);
  const max = own ? s.today : undefined;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return setError("Pick the first and last day.");
    setBusy(true); setError(null); setOkMsg(null);
    const r = await postSick({ action: "report", orgId: s.org!.id, from, to: end, fromPart, toPart: single ? fromPart : toPart, note: note.trim() || undefined, memberId: own ? undefined : forId });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setOkMsg(r.status === "confirmed" ? "Saved and confirmed." : "Reported. Get well soon. Your approver or HR will confirm it.");
    setFrom(""); setTo(""); setNote(""); setFromPart("full"); setToPart("full");
    await s.reload();
  }
  async function takeBack(r: SickRow) {
    const yes = await confirm({ title: "Take this report back?", message: rangeText(r.from_date, r.from_part, r.to_date, r.to_part), confirmLabel: "Take back", destructive: true });
    if (!yes) return;
    setBusy(true); setError(null); setOkMsg(null);
    const res = await postSick({ action: "cancel", sickId: r.id });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    await s.reload();
  }

  return (
    <div className="space-y-3" data-testid="leave-sick">
      <Msg error={error} note={okMsg} testId="sick" />
      <form onSubmit={send}>
        <Panel icon={HeartPulse} title="Report sick" hint="Sick days do not come off your vacation days." testId="leave-sick-form">
          {others && people.length > 1 && (
            <Field id="sk-for" label="For"><Select id="sk-for" value={forId} onChange={(e) => setForId(e.target.value)} className="h-12" data-testid="sk-for">{people.map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? "Me" : nameOf(m.email)}</option>)}</Select></Field>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field id="sk-from" label={single ? "Day" : "First day"}><Input id="sk-from" type="date" value={from} max={max} onChange={(e) => { setFrom(e.target.value); if (to && e.target.value > to) setTo(e.target.value); }} className="h-12" data-testid="sk-from" /></Field>
            <Field id="sk-to" label="Last day (if longer)"><Input id="sk-to" type="date" value={to} min={from || undefined} max={max} onChange={(e) => { setTo(e.target.value); if (e.target.value && e.target.value !== from) { if (fromPart === "am") setFromPart("full"); if (toPart === "pm") setToPart("full"); } }} className="h-12" data-testid="sk-to" /></Field>
          </div>
          {single ? (
            <Field id="sk-part" label="Part of the day"><Select id="sk-part" value={fromPart} onChange={(e) => setFromPart(e.target.value as DayPart)} className="h-12" data-testid="sk-part"><option value="full">Whole day</option><option value="am">Morning</option><option value="pm">Afternoon</option></Select></Field>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Field id="sk-fpart" label="First day"><Select id="sk-fpart" value={fromPart} onChange={(e) => setFromPart(e.target.value as DayPart)} className="h-12"><option value="full">Whole day</option><option value="pm">Afternoon only</option></Select></Field>
              <Field id="sk-tpart" label="Last day"><Select id="sk-tpart" value={toPart} onChange={(e) => setToPart(e.target.value as DayPart)} className="h-12"><option value="full">Whole day</option><option value="am">Morning only</option></Select></Field>
            </div>
          )}
          <Field id="sk-note" label="Note (optional)"><Input id="sk-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className="h-12" data-testid="sk-note" /></Field>
          {ready && <p className="rounded-xl bg-muted p-3 text-sm" data-testid="sk-days" aria-live="polite">{days === 0 ? "Those are weekends, holidays or company closed days, so there is nothing to report." : `${fmtDays(days)} ${days === 1 ? "working day" : "working days"}`}</p>}
          <Button type="submit" className="h-11 w-full" disabled={busy || !ready} data-testid="sk-send">{own ? "Report sick" : "Save for them"}</Button>
        </Panel>
      </form>
      <SetupCard icon={HeartPulse} title="Your sick days" help="What you reported and its answer" end={<HeaderChip>{mine.length}</HeaderChip>} bodyClassName="space-y-0 px-4 py-0" data-testid="leave-my-sick">
        {mine.length === 0 ? <p className="py-4 text-sm text-muted-foreground" data-testid="sk-empty">Nothing reported.</p> : (
          <ul className="divide-y">
            {mine.map((r) => (
              <li key={r.id} className="flex min-h-14 flex-wrap items-center gap-2 py-2 text-sm" data-testid="sk-row">
                <span className="min-w-0 flex-1"><span className="block">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part)}</span><span className="block text-xs text-muted-foreground">{fmtDays(r.days)} {r.days === 1 ? "day" : "days"}</span></span>
                <Chip tone={TONE[r.status]}>{WORD[r.status]}</Chip>
                {r.status === "reported" && <RowAction disabled={busy} onClick={() => void takeBack(r)} aria-label={`Take back ${rangeText(r.from_date, r.from_part, r.to_date, r.to_part)}`} data-testid="sk-cancel">Take back</RowAction>}
              </li>
            ))}
          </ul>
        )}
      </SetupCard>
    </div>
  );
}
