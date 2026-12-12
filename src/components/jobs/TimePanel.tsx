"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { durationText } from "@/lib/jobs/jobs";
import { monthEnd, monthName, monthOf, monthStart, shiftMonth } from "@/lib/jobs/revenue";
import { againstPlan, avgOf, timeStats, type Row } from "@/lib/jobs/stats";
import { useJobs } from "@/lib/jobs/use-jobs";
import { todayISO } from "@/lib/utils";

const Table = ({ title, rows, testId }: { title: string; rows: Row[]; testId: string }) => (
  <section className="rounded-2xl border bg-card" aria-label={title} data-testid={testId}>
    <h3 className="border-b px-4 py-2.5 text-sm font-bold">{title}</h3>
    <ul className="divide-y">
      {rows.map((r) => {
        const avg = avgOf(r);
        return (
          <li key={r.key} className="flex items-center gap-3 px-4 py-2.5 text-sm" data-testid="time-row">
            <span className="min-w-0 flex-1"><b className="block truncate">{r.label}</b><span className="block text-xs text-muted-foreground">{r.jobs} {r.jobs === 1 ? "job" : "jobs"}{r.timed < r.jobs ? `, ${r.timed} timed` : ""}</span></span>
            <span className="text-right"><b className="block tabular-nums">{avg == null ? "-" : durationText(avg)}</b><span className="block text-xs text-muted-foreground">{avg == null ? "no start taps" : "average"}</span></span>
          </li>
        );
      })}
    </ul>
  </section>
);

/** How long jobs take, by person and by type of job, for a month. Only jobs where the person tapped Start have a time. */
export function TimePanel({ orgId, trade }: { orgId: string; trade: string | null }) {
  const [ym, setYm] = useState(() => monthOf(todayISO()));
  const jobs = useJobs(orgId, monthStart(ym), monthEnd(ym));
  const s = useMemo(() => timeStats(jobs.jobs, ym, trade), [jobs.jobs, ym, trade]);
  return (
    <div className="space-y-3" data-testid="time-panel">
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" aria-label="Previous month" onClick={() => setYm(shiftMonth(ym, -1))} data-testid="time-prev"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
        <p className="min-w-0 flex-1 text-center text-[15px] font-bold" data-testid="time-month">{monthName(ym)}</p>
        <Button type="button" variant="outline" size="icon" aria-label="Next month" onClick={() => setYm(shiftMonth(ym, 1))} data-testid="time-next"><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
      </div>
      {s.jobs === 0 ? (
        <EmptyState icon={Timer} tone="spend" title={`No finished jobs in ${monthName(ym)}`} testId="time-empty">When your team finishes jobs, how long each took shows up here.</EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-3 divide-x rounded-2xl border bg-card" data-testid="time-figures">
            <div className="px-3 py-3 pl-4"><p className="text-xs font-medium text-muted-foreground">Finished</p><p className="mt-1 text-[17px] font-bold">{s.jobs}</p></div>
            <div className="px-3 py-3"><p className="text-xs font-medium text-muted-foreground">Time worked</p><p className="mt-1 text-[17px] font-bold">{s.timed ? durationText(s.minutes) : "-"}</p></div>
            <div className="px-3 py-3 pr-4"><p className="text-xs font-medium text-muted-foreground">Average job</p><p className="mt-1 text-[17px] font-bold">{s.avg == null ? "-" : durationText(s.avg)}</p></div>
          </div>
          {s.avg != null && <p className="text-sm text-muted-foreground" data-testid="time-plan">{againstPlan(s.avg, s.planned) ? `Jobs took ${againstPlan(s.avg, s.planned)} on average (planned ${durationText(s.planned!)}).` : ""}{s.timed < s.jobs ? ` ${s.jobs - s.timed} finished without a start tap, so they have no time.` : ""}</p>}
          {s.timed === 0 && <p className="text-sm text-muted-foreground" data-testid="time-hint">Ask your team to tap Start when they arrive. Then their times show here.</p>}
          <Table title="By person" rows={s.byPerson} testId="time-people" />
          <Table title="By type of job" rows={s.byKind} testId="time-kinds" />
        </>
      )}
    </div>
  );
}
