"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Chip, Msg } from "@/components/leave/parts";
import { postRequest } from "@/components/leave/TimeOffTab";
import { postSick } from "@/components/leave/SickPanel";
import { can, selfApproves } from "@/lib/leave/permissions";
import { createClient } from "@/lib/supabase/client";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { fmtDays } from "@/lib/leave/days";
import { nameOf, rangeText, STATUS_WORD } from "@/lib/leave/format";
import type { OrgState, RequestRow, SickRow } from "@/lib/leave/use-leave";

const TONE = { pending: "warn", approved: "good", declined: "plain", cancelled: "plain" } as const;

/** Requests waiting for you, then the last answered ones. The database decides who can answer which request; a refusal shows as a message. */
export function ApprovalsTab({ s }: { s: OrgState }) {
  const me = s.me!;
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const who = (r: RequestRow) => nameOf(s.members.find((m) => m.id === r.member_id)?.email);
  // a person the business lets approve their own requests (Mixed and ticked on their profile, or everyone) answers their own waiting ones too
  const selfOk = me.role === "owner" || (s.features.self_approve && s.org != null && selfApproves(s.org.approval_mode, me)); // the owner can always answer their own request
  const waiting = s.requests.filter((r) => r.status === "pending" && (r.member_id !== me.id || selfOk)).sort((a, b) => a.from_date.localeCompare(b.from_date));
  const done = s.requests.filter((r) => r.status !== "pending" && r.member_id !== me.id).slice(0, 15);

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
      <section className="rounded-2xl border bg-card px-4">
        <div className="flex min-h-12 items-center border-b py-2"><b className="text-[15px]">Waiting for an answer</b></div>
        {waiting.length === 0 ? <p className="py-4 text-sm text-muted-foreground" data-testid="ap-empty">Nothing is waiting. New requests show up here.</p> : (
          <ul className="divide-y">
            {waiting.map((r) => (
              <li key={r.id} className="space-y-2 py-3 text-sm" data-testid="ap-row">
                <div>
                  <b className="block text-[15px]">{who(r)}</b>
                  <span className="block">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part)}</span>
                  <span className="block text-xs text-muted-foreground">{fmtDays(r.days)} {r.days === 1 ? "day" : "days"}{r.note ? ` · ${r.note}` : ""}</span>
                </div>
                {!decides(r) ? <Chip tone="warn">Waiting for an approver</Chip> : reason?.id === r.id ? (
                  <div className="flex flex-wrap gap-2">
                    <Input aria-label="Reason (optional)" placeholder="Reason (optional)" value={reason.text} maxLength={300} onChange={(e) => setReason({ id: r.id, text: e.target.value })} className="h-11 min-w-0 flex-1" data-testid="ap-reason" />
                    <Button variant="destructive" className="h-11" disabled={busy === r.id} onClick={() => void answer(r, false, reason.text.trim() || undefined)} data-testid="ap-confirm-decline">Decline</Button>
                    <Button variant="outline" className="h-11" onClick={() => setReason(null)}>Back</Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Button className="h-11 flex-1" disabled={busy === r.id} onClick={() => void answer(r, true)} data-testid="ap-approve">Approve</Button>
                    <Button variant="outline" className="h-11 flex-1" disabled={busy === r.id} onClick={() => setReason({ id: r.id, text: "" })} data-testid="ap-decline">Decline</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="rounded-2xl border bg-card px-4" data-testid="ap-sick">
        <div className="flex min-h-12 items-center border-b py-2"><b className="text-[15px]">Sick reports</b></div>
        {sickWaiting.length === 0 ? <p className="py-4 text-sm text-muted-foreground" data-testid="ap-sick-empty">No sick reports to confirm.</p> : (
          <ul className="divide-y">
            {sickWaiting.map((r) => (
              <li key={r.id} className="space-y-2 py-3 text-sm" data-testid="ap-sick-row">
                <div>
                  <b className="block text-[15px]">{nameOf(s.members.find((m) => m.id === r.member_id)?.email)}</b>
                  <span className="block">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part)}</span>
                  <span className="block text-xs text-muted-foreground">{fmtDays(r.days)} {r.days === 1 ? "day" : "days"}{r.note ? ` · ${r.note}` : ""}</span>
                </div>
                {confirms(r) ? (
                  <div className="flex gap-2">
                    <Button className="h-11 flex-1" disabled={busy === r.id} onClick={() => void confirmSick(r, true)} data-testid="ap-sick-confirm">Confirm</Button>
                    <Button variant="outline" className="h-11 flex-1" disabled={busy === r.id} onClick={() => void confirmSick(r, false)} data-testid="ap-sick-dismiss">Not confirmed</Button>
                  </div>
                ) : <Chip tone="warn">Waiting for an approver</Chip>}
              </li>
            ))}
          </ul>
        )}
      </section>
      {confirmedSick.length > 0 && (
        <section className="rounded-2xl border bg-card px-4" data-testid="ap-sick-confirmed">
          <div className="flex min-h-12 items-center border-b py-2"><b className="text-[15px]">Confirmed sick leave</b></div>
          <p className="py-2 text-xs text-muted-foreground">Confirmed by mistake? Reopen it. A bonus day taken back for it comes back.</p>
          <ul className="divide-y">
            {confirmedSick.map((r) => (
              <li key={r.id} className="flex min-h-12 items-center gap-2 py-2 text-sm" data-testid="ap-sick-confirmed-row">
                <span className="min-w-0 flex-1"><span className="block truncate">{nameOf(s.members.find((m) => m.id === r.member_id)?.email)}</span><span className="block text-xs text-muted-foreground">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part)}</span></span>
                <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" disabled={busy === r.id} onClick={() => void reopen(r)} aria-label={`Reopen sick leave for ${nameOf(s.members.find((m) => m.id === r.member_id)?.email)}`} data-testid="ap-sick-reopen">Reopen</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {done.length > 0 && (
        <section className="rounded-2xl border bg-card px-4" data-testid="ap-history">
          <div className="flex min-h-12 items-center border-b py-2"><b className="text-[15px]">Answered</b></div>
          <ul className="divide-y">
            {done.map((r) => (
              <li key={r.id} className="flex min-h-12 items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1"><span className="block truncate">{who(r)}</span><span className="block text-xs text-muted-foreground">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part)} · {fmtDays(r.days)} {r.days === 1 ? "day" : "days"}</span></span>
                <Chip tone={TONE[r.status]}>{STATUS_WORD[r.status]}</Chip>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
