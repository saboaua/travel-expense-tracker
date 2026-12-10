"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { roleOf } from "@/components/leave/RolesPanel";
import { LedgerHistory } from "@/components/leave/LedgerHistory";
import { CalendarDays, CalendarOff, Check, ChevronDown, ChevronRight, History, Shield, User, Users, type LucideIcon } from "lucide-react";
import { balanceOf } from "@/lib/leave/allowance";
import { waitingNeed } from "@/lib/leave/request-list";
import { longDate } from "@/lib/holidays/format";
import { fmtDays } from "@/lib/leave/days";
import { ROLE_LABEL } from "@/lib/leave/permissions";
import { rangeText } from "@/lib/leave/format";
import { balanceShares } from "@/lib/leave/overview";
import { seesEveryone } from "@/lib/leave/overview-all";
import { OverviewAll } from "@/components/leave/OverviewAll";
import { Tabs } from "@/components/ui/tabs";
import { initialsOf } from "@/lib/leave/card";
import { personName } from "@/lib/leave/person";
import { TeamCalendar } from "@/components/leave/TeamCalendar";
import { useTeam } from "@/lib/leave/use-team";
import type { OrgState } from "@/lib/leave/use-leave";
import { Button } from "@/components/ui/button";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";

/** One line in a list card: the name on the left, the number on the right. */
const Row = ({ label, value, id }: { label: string; value: string; id: string }) => (
  <div className="flex items-center justify-between gap-3 py-2.5"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-base font-semibold tabular-nums" data-testid={id}>{value}</dd></div>
);
const Card = ({ title, icon, help, children, testId }: { title: string; icon?: LucideIcon; help?: string; children: React.ReactNode; testId?: string }) => (
  <SetupCard icon={icon} title={title} help={help} bodyClassName="space-y-0 px-4 py-1" data-testid={testId}>{children}</SetupCard>
);

/** Owner and HR can switch between their own overview and everyone's; everybody else sees only their own. */
export function OverviewTab({ s, go }: { s: OrgState; go?: (tab: string) => void }) {
  const [view, setView] = useState<"mine" | "all">("mine");
  if (!seesEveryone(s.me?.role)) return <MyOverview s={s} go={go} />;
  return (
    <div className="space-y-3">
      <Tabs label="Overview of" size="lg" semantics="group" value={view} onChange={(v) => setView(v as typeof view)} testIdPrefix="ov-view" options={[{ id: "mine", label: "My overview", icon: User }, { id: "all", label: "All employees", icon: Users }]} />
      {view === "all" ? <OverviewAll s={s} /> : <MyOverview s={s} go={go} />}
    </div>
  );
}

/** Your days this year, your next time off, who is away today, and where your requests go. */
function MyOverview({ s, go }: { s: OrgState; go?: (tab: string) => void }) {
  const me = s.me!;
  const [history, setHistory] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("history") === "1");
  const [histYear, setHistYear] = useState(Number(s.today.slice(0, 4)));
  const onSchedule = me.on_schedule && me.role !== "view";
  const pending = waitingNeed(s.requests, me.id);
  const waitingMine = s.requests.filter((r) => r.member_id === me.id && r.status === "pending");
  const b = balanceOf(s.mine, pending);
  const year = s.today.slice(0, 4);
  const sickDays = s.sick.filter((r) => r.member_id === me.id && r.status === "confirmed" && r.from_date.startsWith(year)).reduce((n, r) => n + r.days, 0);
  const next = s.requests.filter((r) => r.member_id === me.id && r.status === "approved" && r.to_date >= s.today).sort((a, c) => a.from_date.localeCompare(c.from_date))[0];
  const today = useTeam(s.org!.id, s.today, s.today);
  const away = today.rows.filter((r) => r.status === "approved");
  const approverRow = s.members.find((m) => m.id === me.approver_id);
  const approver = approverRow ? personName(approverRow) : null;
  const modeText = s.org!.approval_mode === "approvers" ? "Approvers answer every request." : s.org!.approval_mode === "self" ? "Everyone approves their own requests." : "Some people approve their own requests.";
  const share = balanceShares({ left: b.left, taken: b.taken, closed: b.closed, pending });
  const who = personName(me);
  const rights = [
    me.can_approve ? ["Can approve", "Review and approve time-off requests"] : null,
    me.can_export ? ["Can export", "Download team balances and history"] : null,
    me.approves_own ? ["Approves own requests", "Your own requests need no one else's answer"] : null,
  ].filter((r): r is string[] => r !== null);
  return (
    <div className="grid gap-3 lg:grid-cols-12" data-testid="leave-overview">
      <section className="space-y-5 rounded-2xl border bg-card p-4 md:p-6 lg:col-span-7" aria-label="Your days" data-testid="ov-hero">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary" aria-hidden="true">{initialsOf(who)}</span>
            <h2 className="truncate text-base font-bold">{who}</h2>
            <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground" data-testid="ov-role">{roleOf(s.roles, me)?.name ?? ROLE_LABEL[me.role]}</span>
          </div>
          <Button variant="outline" className="h-11 shrink-0 gap-2" onClick={() => setHistory(true)} data-testid="ov-history-open"><History className="h-4 w-4" aria-hidden="true" />See the history of your days</Button>
        </div>
        {rights.length > 0 && (
          <details className="group rounded-xl border bg-primary/5" data-testid="ov-rights">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-semibold text-muted-foreground [&::-webkit-details-marker]:hidden">
              <Shield className="h-4 w-4" aria-hidden="true" />Your rights <span className="font-normal">({rights.length} active)</span>
              <ChevronDown className="ml-auto h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul className="space-y-2.5 border-t px-3.5 py-3">
              {rights.map(([name, text]) => (
                <li key={name} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-sm">
                  <span className="flex items-center gap-2 font-semibold"><Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />{name}</span>
                  <span className="text-muted-foreground sm:ml-auto">{text}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {onSchedule ? (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">Left this year</p>
                <p className="flex items-baseline gap-2"><span className="text-5xl font-bold leading-none tabular-nums" data-testid="ov-left">{fmtDays(b.left)}</span><span className="text-sm text-muted-foreground">days available</span></p>
              </div>
              <Button variant="outline" className="h-auto min-h-14 justify-start gap-3 rounded-xl px-3.5 py-2.5 text-left" onClick={go ? () => go(me.can_approve ? "approvals" : "timeoff") : undefined} disabled={!go} data-testid="ov-waiting">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-sky-400 text-sm font-bold tabular-nums text-sky-700 dark:text-sky-300" data-testid="ov-pending">{waitingMine.length}</span>
                <span className="min-w-0"><span className="block text-sm font-semibold">Waiting for an answer</span><span className="block text-xs font-normal text-muted-foreground">{waitingMine.length === 0 ? "Nothing is waiting" : "View pending requests"}</span></span>
                <ChevronRight className="ml-2 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Button>
            </div>
            <div className="space-y-2">
              <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${fmtDays(b.taken)} taken, ${fmtDays(pending)} waiting, ${fmtDays(b.closed)} company closed, of ${fmtDays(share.pool)} days`} data-testid="ov-bar">
                <div className="h-full bg-primary" style={{ width: `${share.taken}%` }} />
                <div className="h-full bg-sky-400" style={{ width: `${share.pending}%` }} />
                <div className="h-full bg-slate-400" style={{ width: `${share.closed}%` }} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <ul className="flex flex-wrap gap-x-4 gap-y-1">
                  <li className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />Taken <b className="tabular-nums text-foreground">{fmtDays(b.taken)}</b></li>
                  <li className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-sky-400" aria-hidden="true" />Waiting <b className="tabular-nums text-foreground">{fmtDays(pending)}</b></li>
                  <li className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />Company closed <b className="tabular-nums text-foreground">{fmtDays(b.closed)}</b></li>
                </ul>
                <span className="tabular-nums">{fmtDays(share.pool)} days in all</span>
              </div>
            </div>
          </>
        ) : <p className="text-sm text-muted-foreground">You are not on the vacation schedule, so you have no days to track.</p>}
        <div className="space-y-1 border-t pt-3 text-sm">
          {next && <p data-testid="ov-next"><span className="text-muted-foreground">Next time off: </span>{rangeText(next.from_date, next.from_part, next.to_date, next.to_part, next.mid_part)}</p>}
          {approver && <p className="text-muted-foreground">Your requests go to <b className="text-foreground">{approver}</b>. {modeText}</p>}
          {!approver && <p className="text-muted-foreground">{modeText}</p>}
        </div>
      </section>
      {onSchedule && (
        <div className="space-y-3 lg:col-span-5">
          <Card title="Allowance" icon={CalendarDays} help="Where your days this year come from" testId="ov-allowance">
            <dl className="divide-y">
              <Row label="Days this year" value={fmtDays(b.given)} id="ov-given" />
              <Row label="Carried in" value={fmtDays(b.carried)} id="ov-carried" />
              <Row label="Bonus days" value={fmtDays(b.bonus)} id="ov-bonus" />
              {b.extra > 0 && <Row label="Years of service" value={fmtDays(b.extra)} id="ov-extra" />}
            </dl>
          </Card>
          <Card title="Used & other leave" icon={CalendarOff} help="Days taken, closed days and sick days" testId="ov-used">
            <dl className="divide-y">
              <Row label="Taken" value={fmtDays(b.taken)} id="ov-taken" />
              <Row label="Company closed" value={fmtDays(b.closed)} id="ov-closed" />
              <Row label="Sick days confirmed" value={fmtDays(sickDays)} id="ov-sick" />
            </dl>
          </Card>
        </div>
      )}
      <SetupCard icon={CalendarOff} title="Away today" help={longDate(s.today)} end={!today.loading ? (away.length === 0 ? <HeaderChip tone="good">Full team available</HeaderChip> : <HeaderChip>{away.length}</HeaderChip>) : undefined} className="lg:col-span-12" data-testid="ov-away">
        {today.loading ? <p className="text-sm text-muted-foreground">Loading…</p> : away.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="ov-away-none">No one is away today.</p> : (
          <ul className="space-y-1 text-sm">{away.map((r) => <li key={r.request_id} data-testid="ov-away-row">{r.who}{r.from_part !== "full" && r.from_date === r.to_date ? ` (${r.from_part === "am" ? "morning" : "afternoon"})` : ""}</li>)}</ul>
        )}
      </SetupCard>
      <div className="lg:col-span-12"><TeamCalendar s={s} /></div>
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
