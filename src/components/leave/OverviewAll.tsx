"use client";

import { useMemo, useState } from "react";
import { CalendarRange, ChevronRight, Users } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Chip, Field } from "@/components/leave/parts";
import { LedgerHistory } from "@/components/leave/LedgerHistory";
import { fmtDays } from "@/lib/leave/days";
import { rangeText } from "@/lib/leave/format";
import { personName } from "@/lib/leave/person";
import { pageOf } from "@/lib/leave/request-list";
import { buildLog, employeeBalance, filterLog, logMonths, LOG_TYPES, LOG_TYPE_WORD, monthLabel, spanNote, type BalanceTone, type LogRow, type LogType } from "@/lib/leave/overview-all";
import type { OrgState } from "@/lib/leave/use-leave";
import { cn } from "@/lib/utils";

const BAR: Record<BalanceTone, string> = { good: "bg-emerald-500", warn: "bg-amber-500", bad: "bg-red-600" };
const NUMBER: Record<BalanceTone, string> = { good: "", warn: "text-amber-700 dark:text-amber-400", bad: "text-red-700 dark:text-red-400" };
const days = (n: number) => `${fmtDays(n)} ${n === 1 ? "day" : "days"}`;

/** Vacation blue, sick leave amber, waiting dashed */
function TypeChips({ r }: { r: LogRow }) {
  return (
    <span className="inline-flex flex-wrap justify-end gap-1">
      {(r.kind === "sick" || !r.waiting) && (r.kind === "sick" ? <Chip tone="warn">Sick leave</Chip> : <span className="inline-flex whitespace-nowrap rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-900 dark:bg-blue-950 dark:text-blue-100">Vacation</span>)}
      {r.waiting && <span className="inline-flex whitespace-nowrap rounded-full border border-dashed px-2.5 py-0.5 text-xs font-bold text-muted-foreground">Waiting</span>}
    </span>
  );
}

/** Overview for the owner and HR: everyone's days for the year, and everyone's time off in one log. */
export function OverviewAll({ s }: { s: OrgState }) {
  const year = s.today.slice(0, 4);
  const [open, setOpen] = useState<string | null>(null);
  const [member, setMember] = useState("all");
  const [month, setMonth] = useState(s.today.slice(0, 7));
  const [type, setType] = useState<LogType>("all");
  const [pages, setPages] = useState(1);
  const name = (id: string) => { const m = s.members.find((x) => x.id === id); return m ? personName(m) : "Someone"; };

  const people = useMemo(() => s.members.filter((m) => m.status !== "removed" && m.on_schedule && m.role !== "view").sort((a, b) => personName(a).localeCompare(personName(b))), [s.members]);
  const balances = useMemo(() => new Map(people.map((m) => [m.id, employeeBalance(s.ledger.filter((l) => l.member_id === m.id))] as const)), [people, s.ledger]);
  const everyone = useMemo(() => s.members.filter((m) => m.status !== "removed").sort((a, b) => personName(a).localeCompare(personName(b))), [s.members]);

  const log = useMemo(() => buildLog(s.requests, s.sick), [s.requests, s.sick]);
  const months = useMemo(() => logMonths(log, s.today), [log, s.today]);
  const matching = useMemo(() => filterLog(log, { member, month, type }), [log, member, month, type]);
  const listed = pageOf(matching, pages);
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPages(1); };
  const opened = people.find((m) => m.id === open) ?? null;

  const lineOf = (r: LogRow) => {
    const m = s.members.find((x) => x.id === r.member_id);
    return [m?.company_number ? `No. ${m.company_number}` : "", r.entered_by && r.entered_by !== r.member_id ? `Entered by ${name(r.entered_by)}` : ""].filter(Boolean).join(" · ");
  };

  return (
    <div className="space-y-3" data-testid="ov-all">
      <SetupCard icon={Users} title="Per employee" help={`Balance for ${year}, the whole year, not just this period`} end={<HeaderChip>{people.length}</HeaderChip>} data-testid="ov-all-people">
        {people.length === 0 ? <p className="text-sm text-muted-foreground">Nobody is on the vacation schedule yet.</p> : (
          <ul className="grid gap-x-9 gap-y-1 md:grid-cols-2" data-testid="ov-all-list">
            {people.map((m) => {
              const b = balances.get(m.id)!;
              return (
                <li key={m.id}>
                  <Button type="button" variant="ghost" onClick={() => setOpen(m.id)} className="h-auto w-full flex-col items-stretch gap-1.5 whitespace-normal rounded-xl px-2 py-2.5 text-left font-normal md:h-auto" data-testid="ov-all-row" data-tone={b.tone}>
                    <span className="flex items-start justify-between gap-3">
                      <b className="min-w-0 text-[13px] leading-tight">{personName(m)}</b>
                      <span className="flex shrink-0 items-center gap-1 text-right">
                        <span><b className={cn("block font-mono text-lg leading-none tabular-nums", NUMBER[b.tone])} data-testid="ov-all-left">{fmtDays(b.left)}</b><span className="text-[11px] text-muted-foreground">left of {fmtDays(b.total)}</span></span>
                        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      </span>
                    </span>
                    <span className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${fmtDays(b.left)} of ${fmtDays(b.total)} days left`}><span className={cn("block h-full rounded-full", BAR[b.tone])} style={{ width: `${b.share}%` }} /></span>
                    <span className="text-[11px] text-muted-foreground">{fmtDays(b.taken)} taken</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </SetupCard>

      <SetupCard icon={CalendarRange} title="Time off log" help="Everyone's requests, newest first" end={<HeaderChip>{matching.length} {matching.length === 1 ? "request" : "requests"}</HeaderChip>} bodyClassName="space-y-0 p-0" data-testid="ov-all-log">
        <div className="grid gap-2.5 px-4 pt-3 sm:grid-cols-2">
          <Field id="ov-all-member" label="Employee"><Select id="ov-all-member" value={member} onChange={(e) => reset(setMember)(e.target.value)} className="h-11" data-testid="ov-all-member"><option value="all">All employees</option>{everyone.map((m) => <option key={m.id} value={m.id}>{personName(m)}</option>)}</Select></Field>
          <Field id="ov-all-month" label="Month"><Select id="ov-all-month" value={month} onChange={(e) => reset(setMonth)(e.target.value)} className="h-11" data-testid="ov-all-month"><option value="all">All months</option>{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select></Field>
        </div>
        <div className="border-b px-4 py-3">
          <Tabs label="Type of time off" chips semantics="group" value={type} onChange={(v) => reset(setType)(v as LogType)} testIdPrefix="ov-all-type" options={LOG_TYPES.map((t) => ({ id: t, label: LOG_TYPE_WORD[t] }))} />
        </div>
        {listed.shown.length === 0 ? <p className="p-4 text-sm text-muted-foreground" data-testid="ov-all-empty">No time off matches.</p> : (
          <>
            <table className="hidden w-full border-collapse text-[13px] md:table" data-testid="ov-all-table">
              <thead><tr className="bg-muted/50 text-left text-[11px] font-bold text-muted-foreground"><th className="px-4 py-2.5">Employee</th><th className="px-4 py-2.5">Dates</th><th className="px-4 py-2.5 text-right">Days</th><th className="px-4 py-2.5">Type</th></tr></thead>
              <tbody>
                {listed.shown.map((r) => (
                  <tr key={`${r.kind}-${r.id}`} className="border-t align-top" data-testid="ov-all-item">
                    <td className="px-4 py-3"><b className="block">{name(r.member_id)}</b>{lineOf(r) && <span className="block text-[11px] text-muted-foreground">{lineOf(r)}</span>}</td>
                    <td className="px-4 py-3">{rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}</td>
                    <td className="px-4 py-3 text-right"><b className="font-mono tabular-nums">{fmtDays(r.days)}</b>{spanNote(r) && <span className="block text-[11px] font-normal text-muted-foreground">{spanNote(r)}</span>}</td>
                    <td className="px-4 py-3"><TypeChips r={r} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="divide-y md:hidden" data-testid="ov-all-cards">
              {listed.shown.map((r) => (
                <li key={`${r.kind}-${r.id}`} className="space-y-0.5 px-4 py-3" data-testid="ov-all-item">
                  <div className="flex items-start justify-between gap-2"><b className="text-[13px] leading-tight">{name(r.member_id)}</b><TypeChips r={r} /></div>
                  {lineOf(r) && <p className="text-[11px] text-muted-foreground">{lineOf(r)}</p>}
                  <div className="flex items-baseline justify-between gap-2 text-[13px] font-semibold"><span>{rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part)}</span><b className="shrink-0 font-mono tabular-nums">{days(r.days)}</b></div>
                  {spanNote(r) && <p className="text-[11px] text-muted-foreground">{spanNote(r)}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
        {listed.more > 0 && <div className="border-t p-3"><Button variant="outline" className="h-11 w-full" onClick={() => setPages((n) => n + 1)} data-testid="ov-all-more">Show more ({listed.more} more)</Button></div>}
      </SetupCard>

      {opened && (
        <BottomSheet title={personName(opened)} onClose={() => setOpen(null)} testId="ov-all-sheet" tall>
          <div className="pb-4"><LedgerHistory memberId={opened.id} year={Number(year)} tick={s.ledger} title={`Days in ${year}`} /></div>
        </BottomSheet>
      )}
    </div>
  );
}
