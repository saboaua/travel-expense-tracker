"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { LedgerHistory } from "@/components/leave/LedgerHistory";
import { ExportPanel } from "@/components/leave/ExportPanel";
import { Chip, Panel, RoleBadge } from "@/components/leave/parts";
import { balanceOf } from "@/lib/leave/allowance";
import { fmtDays } from "@/lib/leave/days";
import { nameOf, rangeText } from "@/lib/leave/format";
import { can } from "@/lib/leave/permissions";
import { useTeam } from "@/lib/leave/use-team";
import type { OrgState } from "@/lib/leave/use-leave";
import { Button } from "@/components/ui/button";

const Stat = ({ label, value, id, big }: { label: string; value: string; id: string; big?: boolean }) => (
  <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className={big ? "text-3xl font-bold tabular-nums" : "text-xl font-semibold tabular-nums"} data-testid={id}>{value}</dd></div>
);

/** Your days this year, your next time off, who is away today, and where your requests go. */
export function OverviewTab({ s, go }: { s: OrgState; go: (tab: string) => void }) {
  const me = s.me!;
  const [history, setHistory] = useState(false);
  const [histYear, setHistYear] = useState(Number(s.today.slice(0, 4)));
  const onSchedule = me.on_schedule && me.role !== "view";
  const pending = s.requests.filter((r) => r.member_id === me.id && r.status === "pending").reduce((n, r) => n + r.days, 0);
  const b = balanceOf(s.mine, pending);
  const year = s.today.slice(0, 4);
  const sickDays = s.sick.filter((r) => r.member_id === me.id && r.status === "confirmed" && r.from_date.startsWith(year)).reduce((n, r) => n + r.days, 0);
  const next = s.requests.filter((r) => r.member_id === me.id && r.status === "approved" && r.to_date >= s.today).sort((a, c) => a.from_date.localeCompare(c.from_date))[0];
  const today = useTeam(s.org!.id, s.today, s.today);
  const away = today.rows.filter((r) => r.status === "approved");
  const approver = s.members.find((m) => m.id === me.approver_id)?.email ?? null;
  const modeText = s.org!.approval_mode === "approvers" ? "Approvers answer every request." : s.org!.approval_mode === "self" ? "Everyone approves their own requests." : "Some people approve their own requests.";
  return (
    <div className="space-y-3" data-testid="leave-overview">
      <Panel title="Your days">
        <Button variant="outline" className="h-11 w-full justify-between" onClick={() => setHistory(true)} data-testid="ov-history-open"><span className="truncate">{nameOf(me.email)}</span><span className="text-xs font-semibold text-primary">See the history of your days</span></Button>
        <div className="flex flex-wrap items-center gap-2 text-sm"><RoleBadge role={me.role} />{me.can_approve && <Chip>Can approve</Chip>}{me.can_export && <Chip>Can export</Chip>}{me.approves_own && <Chip>Approves own requests</Chip>}</div>
        {onSchedule ? (
          <>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-4">
              <Stat label="Left this year" value={fmtDays(b.left)} id="ov-left" big />
              <Stat label="Waiting for an answer" value={fmtDays(pending)} id="ov-pending" big />
              <Stat label="Days this year" value={fmtDays(b.given)} id="ov-given" />
              <Stat label="Carried in" value={fmtDays(b.carried)} id="ov-carried" />
              <Stat label="Taken" value={fmtDays(b.taken)} id="ov-taken" />
              <Stat label="Company closed" value={fmtDays(b.closed)} id="ov-closed" />
              <Stat label="Bonus days" value={fmtDays(b.bonus)} id="ov-bonus" />
              {b.extra > 0 && <Stat label="Years of service" value={fmtDays(b.extra)} id="ov-extra" />}
              <Stat label="Sick days confirmed" value={fmtDays(sickDays)} id="ov-sick" />
            </dl>
            <Button type="button" block onClick={() => go("timeoff")} data-testid="ov-ask">Ask for time off</Button>
          </>
        ) : <p className="text-sm text-muted-foreground">You are not on the vacation schedule, so you have no days to track.</p>}
        {next && <p className="text-sm" data-testid="ov-next"><span className="text-muted-foreground">Next time off: </span>{rangeText(next.from_date, next.from_part, next.to_date, next.to_part)}</p>}
        {approver && <p className="text-sm text-muted-foreground">Your requests go to <b className="text-foreground">{nameOf(approver)}</b>.</p>}
      </Panel>
      <Panel title="Away today" testId="ov-away">
        {today.loading ? <p className="text-sm text-muted-foreground">Loading…</p> : away.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="ov-away-none">No one is away today.</p> : (
          <ul className="space-y-1 text-sm">{away.map((r) => <li key={r.request_id} data-testid="ov-away-row">{r.who}{r.from_part !== "full" && r.from_date === r.to_date ? ` (${r.from_part === "am" ? "morning" : "afternoon"})` : ""}</li>)}</ul>
        )}
      </Panel>
      {can(me, "export") && <ExportPanel s={s} />}
      <Panel title={s.org!.name}><p className="text-sm text-muted-foreground">{modeText}</p></Panel>
      {history && (
        <BottomSheet title="Your days" onClose={() => setHistory(false)} testId="ov-history" tall>
          <div className="space-y-4 pb-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Year">
              {Array.from({ length: 4 }, (_, i) => Number(s.today.slice(0, 4)) - i).map((y) => <Button key={y} variant={histYear === y ? "default" : "outline"} size="sm" aria-pressed={histYear === y} onClick={() => setHistYear(y)}>{y}</Button>)}
            </div>
            <LedgerHistory memberId={me.id} year={histYear} tick={s.mine} title={`Your days in ${histYear}`} />
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
