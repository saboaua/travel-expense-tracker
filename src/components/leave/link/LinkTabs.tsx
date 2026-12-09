"use client";

import { useMemo, useState } from "react";
import { CalendarClock, CalendarOff, ChevronDown, ChevronUp, HeartPulse, Info, Palmtree, BookOpen, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import { SetupCard, StatusChip } from "@/components/ui/setup-card";
import { PlainCard } from "@/components/leave/link/LinkShell";
import { useConfirm } from "@/components/ui/confirm";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { RequestEditForm, type EditValues } from "@/components/leave/RequestEditForm";
import { MoveSheet } from "@/components/leave/MoveSheet";
import { daysLeftAfterMove, moveText, openMoveOf } from "@/lib/leave/request-list";
import { HelpBody } from "@/components/help/HelpBody";
import { Chip, Field, Msg, Panel } from "@/components/leave/parts";
import { RangePicker } from "@/components/leave/RangePicker";
import { cancelRequest, cancelSick, editRequest, moveRequest, reportSick, submitRequest, type LinkData, type LinkRequest, type LinkSick } from "@/components/leave/link/api";
import { fmtDays, isIsoDate, hasMiddle, requestLines, totalHalves, validParts, type DayPart } from "@/lib/leave/days";
import { rangeText, STATUS_WORD } from "@/lib/leave/format";
import { longDate } from "@/lib/holidays/format";

const REQ_TONE = { pending: "warn", approved: "good", declined: "bad", cancelled: "plain" } as const;
const SICK_WORD = { reported: "Waiting to be confirmed", confirmed: "Confirmed", dismissed: "Not confirmed", cancelled: "Taken back" } as const;
const SICK_TONE = { reported: "warn", confirmed: "good", dismissed: "plain", cancelled: "plain" } as const;
const WHY: Record<string, string> = { weekend: "weekend", holiday: "holiday", closed: "company closed" };
const dayWord = (n: number) => `${fmtDays(n)} ${n === 1 ? "day" : "days"}`;

/** Row with a tone icon square, two lines and something on the right. */
function Row({ icon: Icon, tone, title, sub, end, children }: { icon: React.ComponentType<{ className?: string }>; tone: string; title: string; sub?: string; end?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="px-4 py-3">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" style={{ color: tone, background: `color-mix(in srgb, ${tone} 12%, transparent)` }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"><Icon className="h-[18px] w-[18px]" /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{title}</span>{sub && <span className="block text-xs text-muted-foreground">{sub}</span>}</span>
        {end}
      </div>
      {children}
    </li>
  );
}

/* ---------- Overview ---------- */
export function LinkOverview({ d }: { d: LinkData }) {
  const b = d.balance;
  const total = b ? (b.total ?? b.given + b.carried) : 0;
  const used = b ? Math.min(100, total > 0 ? Math.round(((b.taken + b.closed + b.pending) / total) * 100) : 0) : 0;
  const sickYear = d.sick.filter((r) => r.status === "confirmed" && r.from_date.startsWith(String(d.year))).reduce((n, r) => n + r.days, 0);
  const coming = useMemo(() => {
    const reqs = d.requests.filter((r) => (r.status === "approved" || r.status === "pending") && r.to_date >= d.today).map((r) => ({ key: r.id, date: r.from_date, kind: "request" as const, r }));
    const closed = d.closed.filter((c) => c.closed_date >= d.today).slice(0, 3).map((c) => ({ key: `c-${c.closed_date}`, date: c.closed_date, kind: "closed" as const, c }));
    return [...reqs, ...closed].sort((a, c) => a.date.localeCompare(c.date)).slice(0, 6);
  }, [d]);
  return (
    <div className="space-y-3" data-testid="link-overview">
      {b ? (
        <section className="space-y-3 rounded-2xl border bg-card p-4" aria-label="Your days">
          <p className="text-xs text-muted-foreground">Vacation days left in {d.year}</p>
          <p className="flex items-baseline gap-2"><span className="font-mono text-5xl font-bold leading-none tabular-nums" data-testid="link-left">{fmtDays(b.left)}</span><span className="text-sm text-muted-foreground">of {fmtDays(total)} days</span></p>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${used}% used`}><div className="h-full bg-primary" style={{ width: `${used}%` }} /></div>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[["Taken", b.taken + b.closed], ["Waiting", b.pending], ["Carried in", b.carried]].map(([k, v]) => <div key={k as string} className="rounded-xl bg-muted/60 py-2"><dd className="text-base font-bold tabular-nums">{fmtDays(v as number)}</dd><dt className="text-[11px] text-muted-foreground">{k}</dt></div>)}
          </dl>
        </section>
      ) : <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">You are not on the vacation schedule, so there are no vacation days to count.</p>}
      <PlainCard><ul><Row icon={HeartPulse} tone="#7c3aed" title="Sick days this year" sub="Sick days do not come off your vacation days." end={<b className="text-base tabular-nums">{fmtDays(sickYear)}</b>} /></ul></PlainCard>
      <SetupCard icon={CalendarClock} title="Coming up" help="Your next days away" bodyClassName="p-0">
        {coming.length === 0 ? <p className="p-4 text-sm text-muted-foreground" data-testid="link-empty">Nothing coming up. Use the Time off tab to ask for days.</p> : (
          <ul className="divide-y">
            {coming.map((x) => x.kind === "closed"
              ? <Row key={x.key} icon={CalendarOff} tone="#16a34a" title="Company closed" sub={`${longDate(x.c.closed_date)} · ${x.c.name}${x.c.deducts === false ? " · No days taken" : ""}`} end={<Chip>Closed</Chip>} />
              : <Row key={x.key} icon={Palmtree} tone="#0b57ff" title={`Vacation · ${dayWord(x.r.days)}`} sub={rangeText(x.r.from_date, x.r.from_part, x.r.to_date, x.r.to_part, x.r.mid_part)} end={<Chip tone={REQ_TONE[x.r.status]}>{STATUS_WORD[x.r.status]}</Chip>} />)}
          </ul>
        )}
      </SetupCard>
      <p className="flex items-start gap-2 rounded-xl bg-muted p-3 text-xs text-muted-foreground"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />You only see your own days here. Your manager sees the team.</p>
    </div>
  );
}

/* ---------- Time off ---------- */
export function LinkTimeOff({ token, d, reload, onSessionLost }: { token: string; d: LinkData; reload: () => Promise<void>; onSessionLost: () => void }) {
  const confirm = useConfirm();
  const [kind, setKind] = useState<"vacation" | "sick">("vacation");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [fromPart, setFromPart] = useState<DayPart>("full");
  const [toPart, setToPart] = useState<DayPart>("full");
  const [midPart, setMidPart] = useState<DayPart>("full");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState<LinkRequest | null>(null);
  const [moving, setMoving] = useState<LinkRequest | null>(null);
  const sick = kind === "sick";
  const single = !!from && (!to || to === from);
  const end = to || from;
  const holidays = useMemo(() => new Set(d.holidays.map((h) => h.holiday_date)), [d.holidays]);
  const closed = useMemo(() => new Map(d.closed.map((c) => [c.closed_date, c.part] as const)), [d.closed]);
  const lastPart = single ? fromPart : toPart;
  const middle = !sick && hasMiddle(from, end);
  const mid: DayPart = middle ? midPart : "full";
  const ready = isIsoDate(from) && isIsoDate(end) && validParts(from, fromPart, end, lastPart);
  const lines = useMemo(() => (ready ? requestLines(from, fromPart, end, lastPart, holidays, closed, mid) : []), [ready, from, end, fromPart, lastPart, holidays, closed, mid]);
  const days = totalHalves(lines) / 2;
  const left = d.balance ? d.balance.available : null;
  const fail = (r: { kind: string; error: string | null }) => { if (r.kind === "locked" || r.kind === "gone" || r.kind === "throttled") return onSessionLost(); setError(r.error ? humanError(r.error) : "That did not work. Check your connection and try again."); };

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return setError("Pick the first and last day.");
    setBusy(true); setError(null); setOkMsg(null);
    const body = { from, to: end, fromPart, toPart: lastPart, ...(sick ? {} : { midPart: mid }), note: note.trim() || undefined };
    const r = sick ? await reportSick(token, body) : await submitRequest(token, body);
    setBusy(false);
    if (!r.ok) { if (r.status === 401) return onSessionLost(); return fail(r); }
    setOkMsg(sick ? "Reported. Get well soon. Your approver or HR will confirm it." : "Sent. You will get an email when it is answered.");
    setFrom(""); setTo(""); setNote(""); setFromPart("full"); setToPart("full"); setMidPart("full");
    await reload();
  }
  async function cancel(r: LinkRequest | LinkSick, isSick: boolean) {
    const retract = !isSick && (r as LinkRequest).status === "approved"; // an approved request that has not started: the days go back
    const range = rangeText(r.from_date, r.from_part, r.to_date, r.to_part, (r as LinkRequest).mid_part);
    const yes = await confirm(retract
      ? { title: "Retract this approved request?", message: `${range}. The ${dayWord(r.days)} go back on your balance.`, confirmLabel: "Retract", destructive: true }
      : { title: isSick ? "Take this report back?" : "Cancel this request?", message: range, confirmLabel: isSick ? "Take back" : "Cancel request", destructive: true });
    if (!yes) return;
    setBusy(true); setError(null); setOkMsg(null);
    const res = isSick ? await cancelSick(token, r.id) : await cancelRequest(token, r.id);
    setBusy(false);
    if (!res.ok) { if (res.status === 401) return onSessionLost(); return fail(res); }
    if (retract) setOkMsg("Retracted. The days are back on your balance.");
    await reload();
  }
  async function saveEdit(r: LinkRequest, v: EditValues): Promise<string | null> {
    const res = await editRequest(token, r.id, { from: v.from, to: v.to, fromPart: v.fromPart, toPart: v.toPart, midPart: v.midPart, note: v.note || undefined });
    if (!res.ok) { if (res.status === 401) { onSessionLost(); return null; } return res.error ? humanError(res.error) : "That did not work. Check your connection and try again."; }
    setEditing(null); setOkMsg("Saved. Your request is still waiting for an answer.");
    await reload();
    return null;
  }
  async function sendMove(r: LinkRequest, v: EditValues): Promise<string | null> {
    const res = await moveRequest(token, r.id, { from: v.from, to: v.to, fromPart: v.fromPart, toPart: v.toPart, midPart: v.midPart, note: v.note || undefined });
    if (!res.ok) { if (res.status === 401) { onSessionLost(); return null; } return res.error ? humanError(res.error) : "That did not work. Check your connection and try again."; }
    setMoving(null); setOkMsg("Sent. Your current days stay booked until it is approved. You will get an email when it is answered.");
    await reload();
    return null;
  }
  /** Take back a move that still waits: the approved days stay booked as they were. */
  async function cancelMove(move: LinkRequest) {
    const yes = await confirm({ title: "Cancel this move?", message: `${rangeText(move.from_date, move.from_part, move.to_date, move.to_part, move.mid_part)}. Your current days stay booked.`, confirmLabel: "Cancel move", destructive: true });
    if (!yes) return;
    setBusy(true); setError(null); setOkMsg(null);
    const res = await cancelRequest(token, move.id);
    setBusy(false);
    if (!res.ok) { if (res.status === 401) return onSessionLost(); return fail(res); }
    setOkMsg("Move cancelled. Your current days stay booked.");
    await reload();
  }
  const mineReq = d.requests.filter((r) => r.status === "pending" || (r.status === "approved" && r.from_date >= d.today));
  const mineSick = d.sick.filter((r) => r.status === "reported");
  const open: { r: LinkRequest | LinkSick; sick: boolean }[] = [...(sick ? [] : mineReq.map((r) => ({ r, sick: false }))), ...(sick ? mineSick.map((r) => ({ r, sick: true })) : [])];

  return (
    <div className="space-y-3" data-testid="link-timeoff">
      <Msg error={error} note={okMsg} testId="link" />
      <form onSubmit={send} className="space-y-3">
        <Panel icon={sick ? HeartPulse : Palmtree} title={sick ? "Report sick" : "Ask for time off"} hint={sick ? "Tell us as soon as you know" : "For yourself only"}>
          <Tabs label="Kind of time off" size="lg" fullWidth semantics="group" value={kind} onChange={(v) => { setKind(v as typeof kind); setError(null); setOkMsg(null); }} options={[{ id: "vacation", label: "Vacation", icon: Palmtree, iconTone: "travel" }, { id: "sick", label: "Sick", icon: HeartPulse, iconTone: "security" }]} />
          <RangePicker idPrefix="lk" testPrefix="lk" from={from} to={to} fromPart={fromPart} toPart={toPart} midPart={midPart} onRange={(f, t) => { setFrom(f); setTo(t); }} onFromPart={setFromPart} onToPart={setToPart} onMidPart={setMidPart} today={d.today} bounds={sick ? { max: d.today } : { min: d.today }} holidays={holidays} closed={closed} lines={lines} showMid={!sick} />
          <Field id="lk-note" label={sick ? "Reason (optional)" : "Note (optional)"}><Input id="lk-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className="h-12" data-testid="lk-note" /></Field>
          {sick && <p className="flex items-start gap-2 rounded-xl bg-muted p-3 text-xs text-muted-foreground"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />Sick days do not come off your vacation days. Your approver or HR will confirm it.</p>}
          {ready && (
            <div className="rounded-xl bg-muted p-3 text-sm" aria-live="polite" data-testid="lk-preview">
              {sick
                ? (days === 0 ? "Those are weekends, holidays or company closed days, so there is nothing to report." : <b>{dayWord(days)}</b>)
                : <><b>{dayWord(days)}</b> come off.{left != null && <> You will have <b>{fmtDays(left - days)}</b> left.</>}</>}
              <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">{lines.filter((l) => l.halves === 0 || l.part !== "full").map((l) => <li key={l.date}>{rangeText(l.date, l.part, l.date, l.part)}{l.halves === 0 ? `: not counted (${WHY[l.why]})` : l.halves === 1 ? ": half a day" : ""}</li>)}</ul>
              {!sick && left != null && days > left && <p className="mt-1 text-xs font-semibold text-red-700 dark:text-red-300">That is more than the {fmtDays(left)} days available.</p>}
            </div>
          )}
        </Panel>
        <Button type="submit" size="xl" block disabled={busy || !ready} data-testid="lk-send">{sick ? "Report sick" : "Send request"}</Button>
        <p className="text-center text-xs text-muted-foreground">{d.person.approverName ? `Your ${sick ? "reports" : "requests"} go to ${d.person.approverName}.` : "Your approver gets it right away."}</p>
      </form>
      <SetupCard icon={CalendarClock} title={sick ? "Your open reports" : "Your requests"} help="What you sent" bodyClassName="p-0" data-testid="link-mine">
        {open.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nothing waiting. Past answers are in Approvals.</p> : (
          <ul className="divide-y">
            {open.map(({ r, sick: s }) => {
              const move = s ? undefined : openMoveOf(d.requests, r.id);
              const line = s ? null : moveText(r as LinkRequest, d.requests);
              return (
              <Row key={r.id} icon={s ? HeartPulse : Palmtree} tone={s ? "#7c3aed" : "#0b57ff"} title={rangeText(r.from_date, r.from_part, r.to_date, r.to_part, (r as LinkRequest).mid_part)} sub={`${s ? "Sick" : "Vacation"} · ${dayWord(r.days)}${line ? ` · ${line}` : ""}`}
                end={<span className="flex flex-wrap items-center justify-end gap-1.5">{move && <StatusChip soft><span data-testid="lk-move-waiting">Move waiting</span></StatusChip>}<Chip tone={s ? SICK_TONE[(r as LinkSick).status] : REQ_TONE[(r as LinkRequest).status]}>{s ? SICK_WORD[(r as LinkSick).status] : STATUS_WORD[(r as LinkRequest).status]}</Chip></span>}>
                <div className="mt-2 flex flex-wrap gap-2">
                  {!s && (r as LinkRequest).status === "approved" && !move && <Button variant="outline" size="sm" disabled={busy} onClick={() => setMoving(r as LinkRequest)} data-testid="lk-move">Move</Button>}
                  {move && (r as LinkRequest).status === "approved" && <Button variant="outline" size="sm" disabled={busy} onClick={() => void cancelMove(move)} data-testid="lk-cancel-move">Cancel move</Button>}
                  {!s && (r as LinkRequest).status === "pending" && <Button variant="outline" size="sm" disabled={busy} onClick={() => setEditing(r as LinkRequest)} data-testid="lk-edit">Edit</Button>}
                  <Button variant="outline" size="sm" className="text-red-700 dark:text-red-300" disabled={busy} onClick={() => void cancel(r, s)} data-testid="lk-cancel">{s ? "Take back" : (r as LinkRequest).status === "approved" ? "Retract" : "Cancel request"}</Button>
                </div>
              </Row>
              );
            })}
          </ul>
        )}
      </SetupCard>
      {moving && <MoveSheet request={moving} holidays={holidays} closed={closed} left={d.balance ? daysLeftAfterMove(d.balance.available, moving.days, 0) : null} minDate={d.today} offerApproveNow={false} onSend={(v) => sendMove(moving, v)} onClose={() => setMoving(null)} idPrefix="lk-mv" />}
      {editing && (
        <BottomSheet title="Change request" onClose={() => setEditing(null)} testId="lk-edit-sheet">
          <RequestEditForm initial={editing} holidays={holidays} closed={closed} left={d.balance ? d.balance.available + editing.days : null} minDate={d.today} onSave={(v) => saveEdit(editing, v)} onCancel={() => setEditing(null)} idPrefix="lk-ed" />
        </BottomSheet>
      )}
    </div>
  );
}

/** Server answers are short codes or sentences; a code shows as a plain line. */
function humanError(e: string): string {
  if (/\s/.test(e)) return e;
  const map: Record<string, string> = { overlap: "You already have time off on one of those days.", balance: "That is more than the days you have left.", closed: "The company is closed on those days.", no_days: "Those days do not count (weekend, holiday or closed).", past: "Pick a day from today on." };
  return map[e] ?? "That did not work. Check the days and try again.";
}

/* ---------- Approvals ---------- */
function Answer({ r }: { r: { status: string; decision_note?: string | null; decided_by_name?: string | null } }) {
  const who = r.decided_by_name ? r.decided_by_name.split(" ")[0] : null;
  if (!r.decision_note) return null;
  return <p className="mt-2 rounded-lg bg-muted/60 px-3 py-2 text-xs"><b>{who ? `${who}:` : "Note:"}</b> {r.decision_note}</p>;
}
export function LinkApprovals({ d }: { d: LinkData }) {
  const reqs = [...d.requests].sort((a, b) => b.from_date.localeCompare(a.from_date));
  const sick = [...d.sick].sort((a, b) => b.from_date.localeCompare(a.from_date));
  return (
    <div className="space-y-3" data-testid="link-approvals">
      <SetupCard icon={ListChecks} title="My requests" help="The latest answers to what you asked" bodyClassName="p-0">
        {reqs.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No requests yet.</p> : (
          <ul className="divide-y">{reqs.map((r) => (
            <Row key={r.id} icon={Palmtree} tone="#0b57ff" title={rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)} sub={`Vacation · ${dayWord(r.days)}${r.status === "pending" ? "" : r.decided_by_name ? ` · ${STATUS_WORD[r.status].toLowerCase()} by ${r.decided_by_name}` : ""}`} end={<Chip tone={REQ_TONE[r.status]}>{STATUS_WORD[r.status]}</Chip>}>
              {r.status === "pending" ? <p className="mt-2 rounded-lg bg-muted/60 px-3 py-2 text-xs">Waiting for {d.person.approverName ?? "your approver"}. You will get an email when it is answered.</p> : <Answer r={r} />}
            </Row>))}</ul>
        )}
      </SetupCard>
      <SetupCard icon={HeartPulse} title="Sick reports" help="What you reported" bodyClassName="p-0">
        {sick.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nothing reported.</p> : (
          <ul className="divide-y">{sick.map((r) => (
            <Row key={r.id} icon={HeartPulse} tone="#7c3aed" title={rangeText(r.from_date, r.from_part, r.to_date, r.to_part)} sub={`Sick · ${dayWord(r.days)}`} end={<Chip tone={SICK_TONE[r.status]}>{SICK_WORD[r.status]}</Chip>}>
              {r.status === "reported" ? <p className="mt-2 rounded-lg bg-muted/60 px-3 py-2 text-xs">Your approver or HR will confirm it.</p> : <Answer r={r} />}
            </Row>))}</ul>
        )}
      </SetupCard>
      <p className="flex items-start gap-2 rounded-xl bg-muted p-3 text-xs text-muted-foreground"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />Only your own requests show here.</p>
    </div>
  );
}

/* ---------- Help ---------- */
export function LinkHelp({ d, contact }: { d: LinkData; contact?: { email?: string | null; phone?: string | null } | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const reach = [contact?.phone && `call or WhatsApp HR at ${contact.phone}`, contact?.email && `email ${contact.email}`].filter(Boolean).join(", or ");
  return (
    <div className="space-y-3" data-testid="link-help">
      <SetupCard icon={BookOpen} title="Help" help="Short answers for your time off page" bodyClassName="p-0">
        {d.help.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No help topics yet.</p> : (
          <ul className="divide-y">{d.help.map((t) => (
            <li key={t.id}>
              <Button variant="ghost" className="h-auto min-h-14 w-full justify-between rounded-none px-4 py-3 text-left text-sm font-semibold" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
                <span className="whitespace-normal">{t.title}</span>{open === t.id ? <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </Button>
              {open === t.id && <div className="px-4 pb-4"><HelpBody body={t.body} /></div>}
            </li>))}</ul>
        )}
      </SetupCard>
      <p className="flex items-start gap-2 rounded-xl bg-muted p-3 text-xs text-muted-foreground"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{reach ? `Still stuck? ${reach[0].toUpperCase()}${reach.slice(1)}.` : "Still stuck? Ask your manager or HR."}</p>
    </div>
  );
}
