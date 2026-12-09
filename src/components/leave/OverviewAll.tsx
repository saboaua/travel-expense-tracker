"use client";

import { useMemo, useState } from "react";
import { BarChart3, CalendarRange, ChevronRight } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { HeaderChip, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { Chip, Field } from "@/components/leave/parts";
import { LedgerHistory } from "@/components/leave/LedgerHistory";
import { fmtDays } from "@/lib/leave/days";
import { rangeText } from "@/lib/leave/format";
import { personName } from "@/lib/leave/person";
import { pageOf } from "@/lib/leave/request-list";
import { alertStage, balanceRow, barScale, buildLog, businessToday, employeeBalance, filterLog, initials, logMonths, LOG_TYPES, LOG_TYPE_WORD, monthLabel, rankByLeft, spanNote, STAGE_LEFT, summaryLine, type AlertStage, type BalanceRow, type LogRow, type LogType, type RowLevel } from "@/lib/leave/overview-all";
import type { OrgState } from "@/lib/leave/use-leave";
import { cn } from "@/lib/utils";

/** The stage colours of the approved mockup (text, tint, ring, bar), as CSS variables a row, chip and bar read; slightly lifted for dark mode. */
const STAGE_VARS: Record<"quiet" | "oct" | "nov" | "dec", string> = {
  quiet: "[--t:#475569] [--tb:#eef2f7] [--tl:#cbd5e1] [--tx:#94a3b8] dark:[--t:#cbd5e1] dark:[--tb:#1e293b] dark:[--tl:#475569] dark:[--tx:#64748b]",
  oct: "[--t:#8a6a00] [--tb:#fff7d6] [--tl:#f5d96b] [--tx:#e8c13a] dark:[--t:#facc15] dark:[--tb:#3b2f05] dark:[--tl:#854d0e] dark:[--tx:#ca8a04]",
  nov: "[--t:#b45309] [--tb:#ffedd5] [--tl:#fdba74] [--tx:#f59e0b] dark:[--t:#fdba74] dark:[--tb:#3a1d07] dark:[--tl:#9a3412] dark:[--tx:#ea580c]",
  dec: "[--t:#b91c1c] [--tb:#fee2e2] [--tl:#fca5a5] [--tx:#dc2626] dark:[--t:#fca5a5] dark:[--tb:#3b0d0d] dark:[--tl:#991b1b] dark:[--tx:#ef4444]",
};
const varsOf = (level: RowLevel | AlertStage): string => (level === "quiet" || level === "oct" || level === "nov" || level === "dec" ? STAGE_VARS[level] : "");
const isStage = (l: RowLevel) => l === "oct" || l === "nov" || l === "dec";
const GOOD_CHIP = "border-transparent bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100";
const BAD_CHIP = "border-transparent bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-100";
const STAGE_CHIP = "border-transparent bg-[var(--tb)] text-[var(--t)]";
const chipClass = (l: RowLevel) => (l === "within" ? GOOD_CHIP : l === "neg" ? BAD_CHIP : cn(STAGE_CHIP, l === "dec" && "border-[var(--tl)]"));
const TICK = "absolute -bottom-1 -top-1 w-0.5 rounded-sm bg-slate-900 dark:bg-slate-100";

/** The bar: green up to the limit tick, the stage colour past it; a negative balance is a full red bar. */
function BalanceBar({ r, label }: { r: BalanceRow; label: string }) {
  const stage = r.level !== "within" && r.level !== "plain" && r.level !== "neg";
  return (
    <span className="relative my-1.5 block h-[9px] rounded-full bg-muted" role="img" aria-label={label}>
      <span className={cn("absolute inset-y-0 left-0 rounded-l-full", r.level === "neg" ? "rounded-full bg-red-600" : stage ? "bg-[var(--tx)] opacity-55" : "bg-emerald-600")} style={{ width: `${r.base}%` }} />
      {r.past > 0 && <span className="absolute inset-y-0 rounded-r-full bg-[var(--tx)]" style={{ left: `${r.base}%`, width: `${r.past}%` }} />}
      {r.tick != null && <span className={TICK} style={{ left: `${r.tick}%` }} aria-hidden="true" />}
    </span>
  );
}

/** The five columns on a tablet and a computer (a phone stacks them): employee, taken / pool, bar, left, status */
const COLS = "md:grid-cols-[minmax(150px,1.4fr)_90px_minmax(110px,1.6fr)_58px_150px] lg:grid-cols-[minmax(190px,1.6fr)_110px_minmax(150px,2fr)_70px_170px]";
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
  const limit = s.org?.carry_limit ?? null;
  const today = useMemo(() => businessToday(s.org?.timezone, s.today), [s.org?.timezone, s.today]);
  const stage = alertStage(today, Number(year));
  const ranked = useMemo(() => {
    const rows = people.map((m) => ({ m, name: personName(m), b: employeeBalance(s.ledger.filter((l) => l.member_id === m.id)) })).map((x) => ({ ...x, left: x.b.left }));
    const scale = barScale(rows.map((x) => x.left));
    return rankByLeft(rows).map((x) => ({ ...x, r: balanceRow(x.left, limit, stage, scale) }));
  }, [people, s.ledger, limit, stage]);
  const summary = useMemo(() => summaryLine(ranked.map((x) => x.r), limit, stage), [ranked, limit, stage]);
  const helpLine = limit == null || stage === "none" ? "Ranked highest to lowest" : `Ranked highest to lowest · ${STAGE_LEFT[stage]} before the Dec 31 cutoff`;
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
      <SetupCard icon={BarChart3} title="Remaining balance by employee" help={helpLine} end={<HeaderChip>{people.length}</HeaderChip>} bodyClassName="space-y-0 p-0" data-testid="ov-all-people">
        {people.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nobody is on the vacation schedule yet.</p> : (
          <>
            {limit == null && <p className="border-b bg-muted/50 px-4 py-2.5 text-xs text-muted-foreground" data-testid="ov-all-nolimit">No carry-forward limit is set, so there is no limit mark or alert. Set it under Manage, Settings (for example 10).</p>}
            {summary && (
              <div className={cn("flex flex-col gap-1 border-b px-4 py-2.5 text-xs font-semibold md:flex-row md:justify-between md:gap-3", summary.stage === "none" ? "bg-muted/50 text-muted-foreground" : cn("bg-[var(--tb)] text-[var(--t)]", varsOf(summary.stage)))} data-testid="ov-all-summary">
                <span>{summary.text}</span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-muted-foreground"><span className="inline-block h-3 w-0.5 bg-slate-900 dark:bg-slate-100" aria-hidden="true" />{fmtDays(limit!)}d limit</span>
              </div>
            )}
            <div className={cn("hidden h-[38px] items-center gap-2.5 border-b px-4 text-[11px] font-bold uppercase tracking-wide text-muted-foreground md:grid lg:gap-3.5", COLS)} aria-hidden="true"><span>Employee</span><span className="text-right">Taken / pool</span><span>{limit == null ? "Remaining" : `Remaining vs. ${fmtDays(limit)}d`}</span><span className="text-right">Left</span><span className="text-right">Status</span></div>
            <ul data-testid="ov-all-list">
              {ranked.map(({ m, name: nm, b, r }) => (
                <li key={m.id} className="border-t first:border-t-0 md:first:border-t">
                  <Button type="button" variant="ghost" onClick={() => setOpen(m.id)} className={cn("grid h-auto min-h-[52px] w-full grid-cols-[minmax(0,1fr)_auto] items-center justify-normal gap-x-2.5 gap-y-0 whitespace-normal rounded-none px-4 py-3 text-left font-normal md:h-auto md:gap-x-2.5 md:py-1.5 lg:gap-x-3.5", COLS, varsOf(r.level), isStage(r.level) && "bg-[linear-gradient(90deg,var(--tb),transparent_70%)]")} data-testid="ov-all-row" data-level={r.level} data-tone={b.tone}>
                    <span className="order-1 flex min-w-0 items-center gap-2.5 md:order-none">
                      <span className={cn("grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full text-[11px] font-bold", r.level === "neg" ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200" : isStage(r.level) ? "bg-card text-[var(--t)] ring-1 ring-inset ring-[var(--tl)]" : "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-200")} aria-hidden="true">{initials(nm)}</span>
                      <b className="min-w-0 whitespace-normal text-[13px] leading-tight md:truncate md:text-sm">{nm}</b>
                    </span>
                    <span className="order-4 font-mono text-xs font-medium text-muted-foreground md:order-none md:text-right"><span data-testid="ov-all-taken">{fmtDays(b.taken)} / {fmtDays(b.total)}d</span><span className="md:hidden"> taken</span></span>
                    <span className="order-3 col-span-2 md:order-none md:col-span-1"><BalanceBar r={r} label={`${fmtDays(b.left)} of ${fmtDays(b.total)} days left`} /></span>
                    <span className="order-2 flex items-center justify-end gap-1 md:order-none">
                      <b className={cn("font-mono text-sm tabular-nums", r.level === "neg" ? "text-red-700 dark:text-red-400" : isStage(r.level) && "text-[var(--t)]")} data-testid="ov-all-left">{fmtDays(b.left)}d</b>
                      <ChevronRight className="h-4 w-4 text-muted-foreground md:hidden" aria-hidden="true" />
                    </span>
                    <span className="order-5 justify-self-end md:order-none">{r.chip && <StatusChip className={cn("px-2.5 py-1 font-bold", chipClass(r.level))}><span data-testid="ov-all-status">{r.chip}</span></StatusChip>}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </>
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
