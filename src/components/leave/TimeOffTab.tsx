"use client";

import { useMemo, useState } from "react";
import { CalendarClock, HeartPulse, Palmtree } from "lucide-react";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { RequestEditForm, type EditValues } from "@/components/leave/RequestEditForm";
import { canEditWaiting, canRetract } from "@/lib/leave/request-list";
import { SickPanel } from "@/components/leave/SickPanel";
import { Chip, Field, MidPartField, Msg, Panel, RowAction } from "@/components/leave/parts";
import { useConfirm } from "@/components/ui/confirm";
import { balanceOf } from "@/lib/leave/allowance";
import { fmtDays, isIsoDate, hasMiddle, requestLines, totalHalves, validParts, type DayPart } from "@/lib/leave/days";
import { rangeText, STATUS_WORD } from "@/lib/leave/format";
import { personName } from "@/lib/leave/person";
import { can, offersApproveNow } from "@/lib/leave/permissions";
import { leaveMessage } from "@/lib/leave/errors";
import type { OrgState, RequestRow } from "@/lib/leave/use-leave";

const WHY: Record<string, string> = { weekend: "weekend", holiday: "holiday", closed: "company closed" };
export const postRequest = async (body: Record<string, unknown>): Promise<{ ok: true; status?: string } | { ok: false; error: string }> => {
  try {
    const r = await fetch("/api/leave/requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as { error?: string; status?: string };
    return r.ok ? { ok: true, status: j.status } : { ok: false, error: j.error ?? leaveMessage(null) };
  } catch { return { ok: false, error: "Could not reach the server. Check your connection and try again." }; }
};
const TONE = { pending: "warn", approved: "good", declined: "plain", cancelled: "plain" } as const;

/** Vacation or sick leave, one switch apart. */
export function TimeOffTab({ s }: { s: OrgState }) {
  const [kind, setKind] = useState<"vacation" | "sick">("vacation");
  return (
    <div className="space-y-3" data-testid="leave-timeoff-tab">
      <Tabs className="lg:max-w-[calc(50%-0.375rem)]" label="Kind of time off" value={kind} onChange={(v) => setKind(v as typeof kind)} size="lg" fullWidth semantics="group" options={[{ id: "vacation", label: "Vacation", icon: Palmtree, iconTone: "travel" }, { id: "sick", label: "Sick", icon: HeartPulse, iconTone: "security" }]} />
      {kind === "vacation" ? <VacationPanel s={s} /> : <div className="max-w-2xl"><SickPanel s={s} /></div>}
    </div>
  );
}

/** Ask for time off: pick the days, see what comes off before sending. Then your requests, with cancel while it is still possible. */
function VacationPanel({ s }: { s: OrgState }) {
  const me = s.me!;
  const confirm = useConfirm();
  const staff = can(me, "enter_vacation_for_others");
  const [forId, setForId] = useState(me.id);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [fromPart, setFromPart] = useState<DayPart>("full");
  const [toPart, setToPart] = useState<DayPart>("full");
  const [midPart, setMidPart] = useState<DayPart>("full");
  const [note, setNote] = useState("");
  const [approveNow, setApproveNow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState<RequestRow | null>(null);
  const single = !!from && (!to || to === from);
  const end = to || from;
  const holidays = useMemo(() => new Set(s.holidays.map((h) => h.holiday_date)), [s.holidays]);
  const closed = useMemo(() => new Map(s.closed.map((c) => [c.closed_date, c.part] as const)), [s.closed]);
  const pendingDays = s.requests.filter((r) => r.member_id === me.id && r.status === "pending").reduce((n, r) => n + r.days, 0);
  const bal = balanceOf(s.mine, pendingDays);
  const middle = hasMiddle(from, end);
  const mid: DayPart = middle ? midPart : "full";
  const ready = isIsoDate(from) && isIsoDate(end) && validParts(from, fromPart, end, single ? fromPart : toPart);
  const lines = useMemo(() => (ready ? requestLines(from, fromPart, end, single ? fromPart : toPart, holidays, closed, mid) : []), [ready, from, end, fromPart, toPart, single, holidays, closed, mid]);
  const days = totalHalves(lines) / 2;
  const people = s.members.filter((m) => m.status !== "removed" && m.on_schedule && m.role !== "view");
  const own = forId === me.id;
  const left = own ? bal.available : null;
  const mine = s.requests.filter((r) => r.member_id === me.id);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return setError("Pick the first and last day.");
    setBusy(true); setError(null); setOkMsg(null);
    const r = await postRequest({ action: "submit", orgId: s.org!.id, from, to: end, fromPart, toPart: single ? fromPart : toPart, midPart: mid, note: note.trim() || undefined, memberId: own ? undefined : forId, approveNow: own && offersApproveNow(s.features.self_approve && s.org ? s.org.approval_mode : "approvers", me) && approveNow });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setOkMsg(r.status === "approved" ? "Saved and approved." : me.role === "owner" && own ? "Sent. Answer it in Approvals." : "Sent. You will hear when it is answered.");
    setFrom(""); setTo(""); setNote(""); setFromPart("full"); setToPart("full"); setMidPart("full");
    await s.reload();
  }
  async function cancel(r: RequestRow) {
    const yes = await confirm({ title: "Cancel this request?", message: rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part), confirmLabel: "Cancel request", destructive: true });
    if (!yes) return;
    setBusy(true); setError(null); setOkMsg(null);
    const res = await postRequest({ action: "cancel", requestId: r.id });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    await s.reload();
  }
  /** Take back an approved request that has not started: the days go back on the balance. */
  async function retract(r: RequestRow) {
    const yes = await confirm({ title: "Retract this approved request?", message: `${rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}. The ${fmtDays(r.days)} ${r.days === 1 ? "day goes" : "days go"} back on your balance.`, confirmLabel: "Retract", destructive: true });
    if (!yes) return;
    setBusy(true); setError(null); setOkMsg(null);
    const res = await postRequest({ action: "cancel", requestId: r.id });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setOkMsg("Retracted. The days are back on your balance.");
    await s.reload();
  }
  async function saveEdit(r: RequestRow, v: EditValues): Promise<string | null> {
    const res = await postRequest({ action: "edit", requestId: r.id, from: v.from, to: v.to, fromPart: v.fromPart, toPart: v.toPart, midPart: v.midPart, note: v.note || undefined });
    if (!res.ok) return res.error;
    setEditing(null); setOkMsg("Saved. The request is still waiting for an answer.");
    await s.reload();
    return null;
  }

  return (
    <div className="space-y-3" data-testid="leave-timeoff">
      <Msg error={error} note={okMsg} testId="timeoff" />
      <div className="grid items-start gap-3 lg:grid-cols-2">
      <form onSubmit={send}>
        <Panel icon={Palmtree} title="Ask for time off" hint={staff ? "Ask for yourself, or save time off for someone else." : "Pick the days. You see what comes off before you send."} testId="leave-request-form">
          {left != null && <p className="w-fit rounded-md bg-muted px-2 py-1 text-xs font-medium tabular-nums" data-testid="to-available">{fmtDays(bal.available)} days available{pendingDays ? ` · ${fmtDays(pendingDays)} waiting` : ""}</p>}
          {staff && people.length > 1 && (
            <Field id="to-for" label="For"><Select id="to-for" value={forId} onChange={(e) => setForId(e.target.value)} className="h-12" data-testid="to-for">{people.map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? `Me (${personName(m)})` : personName(m)}</option>)}</Select></Field>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field id="to-from" label={single ? "Day" : "First day"}><Input id="to-from" type="date" value={from} min={own ? s.today : undefined} onChange={(e) => { setFrom(e.target.value); if (to && e.target.value > to) setTo(e.target.value); }} className="h-12" data-testid="to-from" /></Field>
            <Field id="to-to" label="Last day (if longer)"><Input id="to-to" type="date" value={to} min={from || (own ? s.today : undefined)} onChange={(e) => { setTo(e.target.value); }} className="h-12" data-testid="to-to" /></Field>
          </div>
          {single ? (
            <Field id="to-part" label="Part of the day"><Select id="to-part" value={fromPart} onChange={(e) => setFromPart(e.target.value as DayPart)} className="h-12" data-testid="to-part"><option value="full">Whole day</option><option value="am">Morning</option><option value="pm">Afternoon</option></Select></Field>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Field id="to-fpart" label="First day"><Select id="to-fpart" value={fromPart} onChange={(e) => setFromPart(e.target.value as DayPart)} className="h-12" data-testid="to-fpart"><option value="full">Whole day</option><option value="am">Morning only</option><option value="pm">Afternoon only</option></Select></Field>
              <Field id="to-tpart" label="Last day"><Select id="to-tpart" value={toPart} onChange={(e) => setToPart(e.target.value as DayPart)} className="h-12" data-testid="to-tpart"><option value="full">Whole day</option><option value="am">Morning only</option><option value="pm">Afternoon only</option></Select></Field>
            </div>
          )}
          {middle && <MidPartField id="to-mpart" value={midPart} onChange={setMidPart} testId="to-mpart" />}
          <Field id="to-note" label="Note (optional)"><Input id="to-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className="h-12" data-testid="to-note" /></Field>
          {own && offersApproveNow(s.features.self_approve && s.org ? s.org.approval_mode : "approvers", me) && <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} className="h-5 w-5" data-testid="to-approve-now" /> Approve right away</label>}
          {ready && (
            <div className="rounded-xl bg-muted p-3 text-sm" data-testid="to-preview" aria-live="polite">
              <b className="block text-[15px]" data-testid="to-days">{fmtDays(days)} {days === 1 ? "day" : "days"} will come off</b>
              <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                {lines.filter((l) => l.halves === 0 || l.part !== "full").map((l) => <li key={l.date}>{rangeText(l.date, l.part, l.date, l.part)}{l.halves === 0 ? `: not counted (${WHY[l.why]})` : l.halves === 1 ? ": half a day" : ""}</li>)}
              </ul>
              {left != null && days > left && <p className="mt-1 text-xs font-semibold text-red-700 dark:text-red-300">That is more than the {fmtDays(left)} days available.</p>}
            </div>
          )}
          <Button type="submit" className="h-11 w-full" disabled={busy || !ready} data-testid="to-send">{own || !staff ? "Send request" : "Save for them"}</Button>
        </Panel>
      </form>
      <SetupCard icon={CalendarClock} title="Your requests" help="Change or cancel one while it waits. Retract an approved one before it starts." end={<HeaderChip>{mine.length} {mine.length === 1 ? "entry" : "entries"}</HeaderChip>} bodyClassName="space-y-0 p-0" data-testid="leave-my-requests">
        {mine.length === 0 ? <p className="p-4 text-sm text-muted-foreground" data-testid="to-empty">Nothing yet. Pick the days above to ask for time off.</p> : (
          <ul className="divide-y">
            {mine.map((r) => (
              <li key={r.id} className="flex min-h-14 flex-wrap items-center gap-2 px-4 py-2 text-sm" data-testid="to-row">
                <span className="min-w-0 flex-1">
                  <span className="block">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}</span>
                  <span className="block text-xs text-muted-foreground">{fmtDays(r.days)} {r.days === 1 ? "day" : "days"}{r.decision_note ? ` · ${r.decision_note}` : ""}</span>
                </span>
                <Chip tone={TONE[r.status]}>{STATUS_WORD[r.status]}</Chip>
                {canEditWaiting(r, me) && <RowAction disabled={busy} onClick={() => setEditing(r)} aria-label={`Edit ${rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}`} data-testid="to-edit">Edit</RowAction>}
                {r.status === "pending" && <RowAction disabled={busy} onClick={() => void cancel(r)} aria-label={`Cancel ${rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}`} data-testid="to-cancel">Cancel</RowAction>}
                {canRetract(r, me, s.today) && <RowAction disabled={busy} onClick={() => void retract(r)} aria-label={`Retract ${rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}`} data-testid="to-retract">Retract</RowAction>}
              </li>
            ))}
          </ul>
        )}
      </SetupCard>
      </div>
      {editing && (
        <BottomSheet title="Change request" onClose={() => setEditing(null)} testId="to-edit-sheet">
          <RequestEditForm initial={editing} holidays={holidays} closed={closed} left={bal.available + editing.days} minDate={s.today} onSave={(v) => saveEdit(editing, v)} onCancel={() => setEditing(null)} idPrefix="to-ed" />
        </BottomSheet>
      )}
    </div>
  );
}
