"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { HeaderChip, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { useConfirm } from "@/components/ui/confirm";
import { balanceOf } from "@/lib/leave/allowance";
import { personName } from "@/lib/leave/person";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { Chip, Msg, RowAction } from "@/components/leave/parts";
import { postRequest } from "@/components/leave/TimeOffTab";
import { postSick } from "@/components/leave/SickPanel";
import { can, offersApproveNow, selfApproves } from "@/lib/leave/permissions";
import { MoveSheet } from "@/components/leave/MoveSheet";
import type { EditValues } from "@/components/leave/RequestEditForm";
import { createClient } from "@/lib/supabase/client";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { fmtDays } from "@/lib/leave/days";
import { memberName, rangeText, STATUS_WORD } from "@/lib/leave/format";
import { initialsOf } from "@/lib/leave/card";
import { FILTER_WORD, answerLine, canMove, canRetract, countByStatus, daysLeftAfterMove, filterRequests, moveText, openMoveOf, pageOf, STATUS_FILTERS, type StatusFilter } from "@/lib/leave/request-list";
import { Ban, BriefcaseMedical, CheckCheck, CircleCheck, Hourglass, LayoutList, ListChecks, CircleX } from "lucide-react";
import type { OrgState, RequestRow, SickRow } from "@/lib/leave/use-leave";

const FILTER_ICON = { all: LayoutList, pending: Hourglass, approved: CircleCheck, declined: CircleX, cancelled: Ban } as const;
const TONE = { pending: "warn", approved: "good", declined: "plain", cancelled: "plain" } as const;

/** Requests waiting for you, then the last answered ones. The database decides who can answer which request; a refusal shows as a message. */
export function ApprovalsTab({ s }: { s: OrgState }) {
  const me = s.me!;
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [person, setPerson] = useState("all");
  const [pages, setPages] = useState(1);
  const [moving, setMoving] = useState<RequestRow | null>(null);
  const holidays = useMemo(() => new Set(s.holidays.map((h) => h.holiday_date)), [s.holidays]);
  const closed = useMemo(() => new Map(s.closed.map((c) => [c.closed_date, c.part] as const)), [s.closed]);
  const who = (r: { member_id: string }) => memberName(s.members, r.member_id);
  // a person the business lets approve their own requests (Mixed and ticked on their profile, or everyone) answers their own waiting ones too
  const selfOk = me.role === "owner" || (s.features.self_approve && s.org != null && selfApproves(s.org.approval_mode, me)); // the owner can always answer their own request
  const waiting = s.requests.filter((r) => r.status === "pending" && (r.member_id !== me.id || selfOk)).sort((a, b) => a.from_date.localeCompare(b.from_date));
  const staff = me.role === "owner" || me.role === "hr"; // owner and HR see every request, answered or waiting, their own included
  const done = staff ? [] : s.requests.filter((r) => r.status !== "pending" && r.member_id !== me.id).slice(0, 15);
  const counts = countByStatus(s.requests, person);
  const listed = pageOf(filterRequests(s.requests, filter, person), pages);
  const people = [...s.members].sort((a, b) => personName(a).localeCompare(personName(b)));

  // one card for each person, the earliest request first
  const groups = (() => { const m = new Map<string, RequestRow[]>(); for (const r of waiting) m.set(r.member_id, [...(m.get(r.member_id) ?? []), r]); return [...m.entries()].map(([id, rows]) => ({ id, rows })); })();
  const myBalance = balanceOf(s.mine, s.requests.filter((r) => r.member_id === me.id && r.status === "pending").reduce((n, r) => n + r.days, 0));
  const confirm = useConfirm();

  // may this person answer this request? (the database decides for real; this only hides buttons that would be refused)
  const decides = (r: RequestRow) => { if (r.member_id === me.id) return selfOk; const t = s.members.find((m) => m.id === r.member_id); return me.role === "owner" || (can(me, "approve") && !!t && (!t.approver_id || t.approver_id === me.id)); };
  const confirms = (r: SickRow) => { const t = s.members.find((m) => m.id === r.member_id); return me.role === "owner" || (r.member_id !== me.id && (me.role === "hr" || (me.role === "approver" && !!t && (!t.approver_id || t.approver_id === me.id)))); };
  const sickWaiting = s.sick.filter((r) => r.status === "reported" && (r.member_id !== me.id || me.role === "owner")).sort((a, b) => a.from_date.localeCompare(b.from_date));
  const confirmedSick = s.sick.filter((r) => r.status === "confirmed" && (me.role === "owner" || (me.role === "hr" && r.member_id !== me.id))).slice(0, 10);
  async function reopen(r: SickRow) {
    setBusy(r.id); setError(null);
    const { error: err } = await createClient().rpc("leave_reopen_sick", { p_sick: r.id });
    setBusy(null);
    if (err) setError(leaveMessage(leaveCode(err.message)));
    await s.reload();
  }
  async function confirmSick(r: SickRow, yes: boolean) {
    setBusy(r.id); setError(null);
    const res = await postSick({ action: "confirm", sickId: r.id, confirm: yes });
    setBusy(null);
    if (!res.ok) setError(res.error);
    await s.reload();
  }

  /** Approve a person's waiting requests one after the other; it stops at the first one the database refuses. */
  async function approveAll(name: string, rows: RequestRow[]) {
    const days = rows.reduce((n, r) => n + r.days, 0);
    if (!(await confirm({ title: `Approve all for ${name}?`, message: `${rows.length} requests, ${fmtDays(days)} ${days === 1 ? "day" : "days"} in all.`, confirmLabel: "Approve all" }))) return;
    setError(null);
    for (const r of rows) {
      setBusy(r.id);
      const res = await postRequest({ action: "decide", requestId: r.id, approve: true });
      if (!res.ok) { setError(res.error); break; }
    }
    setBusy(null);
    await s.reload();
  }

  /** Take back an approved request that has not started (owner / HR, anyone's): the days go back on the person's balance. */
  async function retract(r: RequestRow) {
    const days = `${fmtDays(r.days)} ${r.days === 1 ? "day" : "days"}`;
    const mine = r.member_id === me.id;
    if (!(await confirm({ title: "Retract this approved request?", message: `${who(r)}, ${rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}. The ${days} go back on ${mine ? "your" : "their"} balance.`, confirmLabel: "Retract", destructive: true }))) return;
    setBusy(r.id); setError(null);
    const res = await postRequest({ action: "cancel", requestId: r.id });
    setBusy(null);
    if (!res.ok) setError(res.error);
    await s.reload();
  }

  /** Days a person has to spend now (this year's lines, less their waiting requests); owner and HR see everyone's lines. */
  const availableOf = (memberId: string) => balanceOf(s.ledger.filter((l) => l.member_id === memberId), s.requests.filter((r) => r.member_id === memberId && r.status === "pending").reduce((n, r) => n + r.days, 0)).available;
  async function sendMove(r: RequestRow, v: EditValues): Promise<string | null> {
    const res = await postRequest({ action: "move", requestId: r.id, from: v.from, to: v.to, fromPart: v.fromPart, toPart: v.toPart, midPart: v.midPart, note: v.note || undefined, approveNow: v.approveNow === true });
    if (!res.ok) return res.error;
    setMoving(null);
    await s.reload();
    return null;
  }
  /** Take back a move that still waits: the original stays booked as it was. */
  async function cancelMove(move: RequestRow) {
    if (!(await confirm({ title: "Cancel this move?", message: `${who(move)}, ${rangeText(move.from_date, move.from_part, move.to_date, move.to_part, move.mid_part)}. The current days stay booked.`, confirmLabel: "Cancel move", destructive: true }))) return;
    setBusy(move.id); setError(null);
    const res = await postRequest({ action: "cancel", requestId: move.id });
    setBusy(null);
    if (!res.ok) setError(res.error);
    await s.reload();
  }

  async function answer(r: RequestRow, approve: boolean, note?: string) {
    setBusy(r.id); setError(null);
    const res = await postRequest({ action: "decide", requestId: r.id, approve, note });
    setBusy(null);
    if (!res.ok) setError(res.error);
    setReason(null);
    await s.reload();
  }

  return (
    <div className="space-y-3" data-testid="leave-approvals">
      <Msg error={error} testId="approvals" />
      <SetupCard icon={Hourglass} title="Waiting for an answer" help="Grouped by team member for faster review" end={waiting.length > 0 ? <span data-testid="ap-total"><HeaderChip>{waiting.length} {waiting.length === 1 ? "request" : "requests"} · {fmtDays(waiting.reduce((n, r) => n + r.days, 0))} days total</HeaderChip></span> : undefined} data-testid="ap-waiting">
        {waiting.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="ap-empty">Nothing is waiting. New requests show up here.</p> : groups.map((g) => {
          const person = s.members.find((m) => m.id === g.id);
          const name = who({ member_id: g.id });
          const total = g.rows.reduce((n, r) => n + r.days, 0);
          const answerable = g.rows.filter(decides);
          return (
            <div key={g.id} className="overflow-hidden rounded-xl border" data-testid="ap-group">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary" aria-hidden="true">{initialsOf(name)}</span>
                  <div className="min-w-0"><b className="block truncate text-[15px]">{name}</b><span className="block text-xs text-muted-foreground">{g.rows.length} {g.rows.length === 1 ? "request" : "requests"} · {fmtDays(total)} {total === 1 ? "day" : "days"} total{g.id === me.id ? ` · ${fmtDays(myBalance.available)} days available` : ""}</span></div>
                </div>
                {answerable.length > 1 && <Button variant="outline" size="sm" className="h-9" disabled={busy !== null} onClick={() => void approveAll(person ? personName(person) : name, answerable)} data-testid="ap-approve-all">Approve all ({answerable.length})</Button>}
              </div>
              <ul className="divide-y">
                {g.rows.map((r) => (
                  <li key={r.id} className="px-4 py-3 text-sm" data-testid="ap-row">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="flex min-w-0 flex-1 basis-full items-center justify-between gap-2 sm:basis-0 sm:justify-start">
                        <span className="min-w-0"><span className="block" data-testid="ap-line">{moveText(r, s.requests) ?? rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}</span>{r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}</span>
                        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums">{fmtDays(r.days)} {r.days === 1 ? "day" : "days"}</span>
                      </div>
                      {!decides(r) ? <Chip tone="warn">Waiting for an approver</Chip> : reason?.id === r.id ? (
                        <div className="flex w-full flex-wrap gap-2">
                          <Input aria-label="Reason (optional)" placeholder="Reason (optional)" value={reason.text} maxLength={300} onChange={(e) => setReason({ id: r.id, text: e.target.value })} className="h-11 min-w-0 flex-1" data-testid="ap-reason" />
                          <Button variant="destructive" className="h-11" disabled={busy === r.id} onClick={() => void answer(r, false, reason.text.trim() || undefined)} data-testid="ap-confirm-decline">Decline</Button>
                          <Button variant="outline" className="h-11" onClick={() => setReason(null)}>Back</Button>
                        </div>
                      ) : (
                        <div className="flex w-full gap-2 sm:w-auto">
                          <Button variant="outline" className="h-11 flex-1 sm:flex-none sm:px-5" disabled={busy === r.id} onClick={() => setReason({ id: r.id, text: "" })} data-testid="ap-decline">Decline</Button>
                          <Button className="h-11 flex-1 sm:flex-none sm:px-5" disabled={busy === r.id} onClick={() => void answer(r, true)} data-testid="ap-approve">Approve</Button>
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </SetupCard>
      {staff && (
        <SetupCard icon={ListChecks} title="All requests" help="Every request in the business, newest first" end={<HeaderChip>{counts[filter]}</HeaderChip>} bodyClassName="space-y-0 p-0" data-testid="ap-all">
          <div className="space-y-2 px-4 py-3">
            <Tabs label="Filter requests by status" size="md" wrap fullWidth value={filter} onChange={(v) => { setFilter(v as StatusFilter); setPages(1); }} testIdPrefix="ap-filter"
              options={STATUS_FILTERS.map((f) => ({ id: f, label: FILTER_WORD[f], icon: FILTER_ICON[f], count: counts[f] }))} />
            <Select aria-label="Person" value={person} onChange={(e) => { setPerson(e.target.value); setPages(1); }} className="h-11" data-testid="ap-person">
              <option value="all">All people</option>
              {people.map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? `${personName(m)} (me)` : personName(m)}</option>)}
            </Select>
          </div>
          {listed.shown.length === 0 ? <p className="border-t p-4 text-sm text-muted-foreground" data-testid="ap-all-empty">No requests match.</p> : (
            <ul className="divide-y border-t">
              {listed.shown.map((r) => {
                const by = r.decided_by ? who({ member_id: r.decided_by }) : null;
                const line = answerLine(r.status, by, r.decision_note);
                const move = openMoveOf(s.requests, r.id);
                return (
                  <li key={r.id} className="px-4 py-3 text-sm" data-testid="ap-all-row">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <span className="min-w-0 flex-1 basis-56">
                        <b className="block truncate text-[15px]">{who(r)}</b>
                        <span className="block">{moveText(r, s.requests) ?? rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}</span>
                        {line && <span className="block text-xs text-muted-foreground">{line}</span>}
                        {r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}
                      </span>
                      <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums">{fmtDays(r.days)} {r.days === 1 ? "day" : "days"}</span>
                      <Chip tone={TONE[r.status]}>{STATUS_WORD[r.status]}</Chip>
                      {move && <StatusChip soft><span data-testid="ap-move-waiting">Move waiting</span></StatusChip>}
                      {canMove(r, me, s.today, s.requests) && <RowAction disabled={busy === r.id} onClick={() => setMoving(r)} aria-label={`Move ${who(r)}, ${rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}`} data-testid="ap-move">Move</RowAction>}
                      {move && r.status === "approved" && <RowAction disabled={busy === move.id} onClick={() => void cancelMove(move)} aria-label={`Cancel the move of ${who(r)}, ${rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}`} data-testid="ap-cancel-move">Cancel move</RowAction>}
                      {canRetract(r, me, s.today) && <RowAction disabled={busy === r.id} onClick={() => void retract(r)} aria-label={`Retract ${who(r)}, ${rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}`} data-testid="ap-retract">Retract</RowAction>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {listed.more > 0 && (
            <div className="border-t p-3"><Button variant="outline" className="h-11 w-full" onClick={() => setPages((n) => n + 1)} data-testid="ap-show-more">Show more ({listed.more} more)</Button></div>
          )}
        </SetupCard>
      )}
      <SetupCard icon={BriefcaseMedical} title="Sick reports" help="Confirm a report so it counts" end={sickWaiting.length === 0 ? <HeaderChip tone="good">All caught up</HeaderChip> : <HeaderChip>{sickWaiting.length}</HeaderChip>} bodyClassName="space-y-0 p-0" data-testid="ap-sick">
        {sickWaiting.length === 0 && <p className="p-4 text-sm text-muted-foreground" data-testid="ap-sick-empty">No sick reports to confirm.</p>}
        {sickWaiting.length > 0 && (
          <ul className="divide-y border-t">
            {sickWaiting.map((r) => (
              <li key={r.id} className="px-4 py-3 text-sm" data-testid="ap-sick-row">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
                  <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary" aria-hidden="true">{initialsOf(who(r))}</span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2"><b className="truncate text-[15px]">{who(r)}</b><span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums">{fmtDays(r.days)} {r.days === 1 ? "day" : "days"}</span></p>
                      <p className="text-muted-foreground">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part)}</p>
                      {r.note && <p className="text-xs text-muted-foreground">{r.note}</p>}
                    </div>
                  </div>
                  {confirms(r) ? (
                    <div className="flex w-full gap-2 sm:w-auto">
                      <Button variant="outline" className="h-11 flex-1 sm:flex-none sm:px-5" disabled={busy === r.id} onClick={() => void confirmSick(r, false)} data-testid="ap-sick-dismiss">Not confirmed</Button>
                      <Button className="h-11 flex-1 sm:flex-none sm:px-5" disabled={busy === r.id} onClick={() => void confirmSick(r, true)} data-testid="ap-sick-confirm">Confirm</Button>
                    </div>
                  ) : <Chip tone="warn">Waiting for an approver</Chip>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SetupCard>
      {confirmedSick.length > 0 && (
        <SetupCard icon={CheckCheck} title="Confirmed sick leave" help="Confirmed by mistake? Reopen it. A bonus day taken back for it comes back." end={<HeaderChip>{confirmedSick.length}</HeaderChip>} bodyClassName="space-y-0 px-4 py-0" data-testid="ap-sick-confirmed">
          <ul className="divide-y">
            {confirmedSick.map((r) => (
              <li key={r.id} className="flex min-h-12 items-center gap-2 py-2 text-sm" data-testid="ap-sick-confirmed-row">
                <span className="min-w-0 flex-1"><span className="block truncate">{who(r)}</span><span className="block text-xs text-muted-foreground">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part)}</span></span>
                <RowAction disabled={busy === r.id} onClick={() => void reopen(r)} aria-label={`Reopen sick leave for ${who(r)}`} data-testid="ap-sick-reopen">Reopen</RowAction>
              </li>
            ))}
          </ul>
        </SetupCard>
      )}
      {done.length > 0 && (
        <SetupCard icon={ListChecks} title="Answered" help="The latest answers to requests" end={<HeaderChip>{done.length}</HeaderChip>} bodyClassName="space-y-0 px-4 py-0" data-testid="ap-history">
          <ul className="divide-y">
            {done.map((r) => (
              <li key={r.id} className="flex min-h-12 items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1"><span className="block truncate">{who(r)}</span><span className="block text-xs text-muted-foreground">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)} · {fmtDays(r.days)} {r.days === 1 ? "day" : "days"}</span></span>
                <Chip tone={TONE[r.status]}>{STATUS_WORD[r.status]}</Chip>
              </li>
            ))}
          </ul>
        </SetupCard>
      )}
      {moving && <MoveSheet request={moving} name={moving.member_id === me.id ? null : who(moving)} holidays={holidays} closed={closed} left={daysLeftAfterMove(availableOf(moving.member_id), moving.days, 0)} minDate={s.today}
        offerApproveNow={moving.member_id === me.id && offersApproveNow(s.features.self_approve && s.org ? s.org.approval_mode : "approvers", me)} onSend={(v) => sendMove(moving, v)} onClose={() => setMoving(null)} idPrefix="ap-mv" />}
    </div>
  );
}
