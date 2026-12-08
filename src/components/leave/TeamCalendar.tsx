"use client";

import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SetupCard } from "@/components/ui/setup-card";
import { Tabs } from "@/components/ui/tabs";
import { Chip } from "@/components/leave/parts";
import { eachDay, requestLines, type DayPart } from "@/lib/leave/days";
import { longDate } from "@/lib/holidays/format";
import { PART_WORD } from "@/lib/leave/format";
import { useTeam, type TeamRow } from "@/lib/leave/use-team";
import type { OrgState } from "@/lib/leave/use-leave";
import { cn } from "@/lib/utils";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
type Away = { id: string; who: string; part: DayPart; status: TeamRow["status"]; kind: TeamRow["kind"] };
const KIND_WORD = { vacation: "", sick: " · sick", away: "" } as const;

/** Who is away, for the whole business. A compact month with dots and the chosen day listed below, or an agenda of what is coming. Names show in the cells on a wide screen. */
/** Whole days, mornings and afternoons each get their own colour, so a half day reads at a glance. A waiting request is dashed. */
const PART_CHIP: Record<"full" | "am" | "pm", { on: string; wait: string; dot: string }> = {
  full: { on: "bg-primary/15 text-foreground", wait: "border border-dashed border-primary/60 text-muted-foreground", dot: "bg-primary" },
  am: { on: "bg-sky-200 text-sky-950 dark:bg-sky-900 dark:text-sky-50", wait: "border border-dashed border-sky-500 text-sky-900 dark:text-sky-100", dot: "bg-sky-500" },
  pm: { on: "bg-violet-200 text-violet-950 dark:bg-violet-900 dark:text-violet-50", wait: "border border-dashed border-violet-500 text-violet-900 dark:text-violet-100", dot: "bg-violet-500" },
};

export function TeamCalendar({ s }: { s: OrgState }) {
  const [now] = useState(() => ({ y: Number(s.today.slice(0, 4)), m: Number(s.today.slice(5, 7)) - 1 }));
  const [cur, setCur] = useState(now);
  const [view, setView] = useState<"month" | "agenda">("month");
  const [picked, setPicked] = useState<string>(s.today);
  const first = iso(cur.y, cur.m, 1);
  const daysIn = new Date(Date.UTC(cur.y, cur.m + 1, 0)).getUTCDate();
  const last = iso(cur.y, cur.m, daysIn);
  const agendaTo = useMemo(() => { const d = new Date(`${s.today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 90); return d.toISOString().slice(0, 10); }, [s.today]);
  const range = view === "month" ? { from: first, to: last } : { from: s.today, to: agendaTo };
  const team = useTeam(s.org!.id, range.from, range.to);
  const holidays = useMemo(() => new Map(s.holidays.map((h) => [h.holiday_date, h.name] as const)), [s.holidays]);
  const closed = useMemo(() => new Map(s.closed.map((c) => [c.closed_date, c.part] as const)), [s.closed]);
  const deductsOn = useMemo(() => { const m = new Map<string, boolean>(); for (const c of s.closed) m.set(c.closed_date, (m.get(c.closed_date) ?? false) || c.deducts !== false); return m; }, [s.closed]); // date -> does a closure that day come off everyone's days
  const closedSub = (d: string) => (deductsOn.get(d) === false ? "No days taken" : "Comes off everyone's days");
  const holidaySet = useMemo(() => new Set(holidays.keys()), [holidays]);

  // every away day -> who is away and for which part
  const byDay = useMemo(() => {
    const m = new Map<string, Away[]>();
    for (const r of team.rows) {
      for (const l of requestLines(r.from_date, r.from_part, r.to_date, r.to_part, holidaySet, closed, r.mid_part ?? "full")) {
        if (l.why === "weekend" || l.why === "holiday") continue;
        m.set(l.date, [...(m.get(l.date) ?? []), { id: r.request_id, who: r.who, part: l.part, status: r.status, kind: r.kind }]);
      }
    }
    return m;
  }, [team.rows, holidaySet, closed]);

  const lead = (new Date(Date.UTC(cur.y, cur.m, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => iso(cur.y, cur.m, i + 1))];
  const step = (n: number) => setCur((c) => { const d = new Date(Date.UTC(c.y, c.m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const canBack = cur.y > now.y || cur.m > 0;
  const dayList = byDay.get(picked) ?? [];
  const agenda = useMemo(() => eachDay(s.today, agendaTo).filter((d) => byDay.has(d) || holidays.has(d) || closed.has(d)), [s.today, agendaTo, byDay, holidays, closed]);

  const agendaMonths = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const d of agenda) m.set(d.slice(0, 7), [...(m.get(d.slice(0, 7)) ?? []), d]);
    return [...m.entries()];
  }, [agenda]);
  /** What one day lists: each person away, the holiday, and a company closed day. */
  const agendaRows = (d: string) => {
    const rows: { key: string; kind: "away" | "holiday" | "closed"; title: string; sub: string; chips: string[] }[] = [];
    const shut = closed.get(d), hol = holidays.get(d);
    const away = byDay.get(d) ?? [];
    if (shut) rows.push({ key: "closed", kind: "closed", title: `Company closed (${PART_WORD[shut].toLowerCase()})`, sub: closedSub(d), chips: ["Closure"] });
    if (hol) rows.push({ key: "holiday", kind: "holiday", title: hol, sub: "Public holiday", chips: ["Holiday"] });
    for (const a of away) rows.push({ key: a.id, kind: "away", title: a.who, sub: `${a.part === "full" ? "Whole day" : PART_WORD[a.part]}${KIND_WORD[a.kind]}`, chips: [a.status === "pending" ? "Waiting" : "Away"] });
    return rows;
  };

  return (
    <SetupCard icon={CalendarDays} title="Team calendar" help="Who is away, closed days and public holidays" data-testid="leave-team-calendar" bodyClassName="space-y-3 p-3 md:p-4">
      <Tabs label="Calendar view" value={view} onChange={(v) => setView(v as typeof view)} size="lg" fullWidth options={[{ id: "month", label: "Month", icon: CalendarDays, iconTone: "travel" }, { id: "agenda", label: "Agenda", icon: ListChecks, iconTone: "documents" }]} semantics="group" />
      {team.failed && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" data-testid="tc-failed">The calendar could not load. Run the latest SQL file, then reload.</p>}
      {view === "month" ? (
        <>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <Button type="button" variant="ghost" size="icon" disabled={!canBack} onClick={() => step(-1)} aria-label="Previous month" data-testid="tc-prev"><ChevronLeft className="h-5 w-5" /></Button>
              <b className="text-[15px]" data-testid="tc-title">{MONTHS[cur.m]} {cur.y}</b>
              <Button type="button" variant="ghost" size="icon" onClick={() => step(1)} aria-label="Next month" data-testid="tc-next"><ChevronRight className="h-5 w-5" /></Button>
            </div>
            <div className="grid grid-cols-7 gap-px text-center text-xs text-muted-foreground md:gap-1 md:text-left md:font-medium" aria-hidden="true">{WEEK.map((w) => <span key={w} className="py-1 md:px-2">{w}</span>)}</div>
            <div className="grid grid-cols-7 gap-1 md:gap-1.5" role="grid" aria-label={`${MONTHS[cur.m]} ${cur.y}`}>
              {cells.map((d, i) => {
                if (!d) return <span key={`b${i}`} className="hidden rounded-lg bg-muted/30 md:block" aria-hidden="true" />;
                const away = byDay.get(d) ?? [];
                const hol = holidays.get(d), shut = closed.get(d), off = i % 7 >= 5;
                const day = Number(d.slice(8));
                return (
                  <Button key={d} type="button" variant="ghost" role="gridcell" aria-selected={d === picked} onClick={() => setPicked(d)} data-testid="tc-day" data-date={d} data-away={away.length}
                    aria-label={`${longDate(d)}${hol ? `, ${hol}` : ""}${shut ? `, company closed${shut === "full" ? "" : ` ${shut}`}` : ""}${away.length ? `, ${away.length} away` : ""}`}
                    className={cn("h-auto min-h-12 flex-col items-center justify-start gap-1 whitespace-normal rounded-lg p-1 text-sm font-normal transition-colors md:h-auto md:min-h-24 md:items-stretch md:border md:p-2", off ? "text-muted-foreground md:bg-muted/30" : "md:bg-card", hol && "bg-amber-100 md:bg-amber-100 dark:bg-amber-950/60 md:dark:bg-amber-950/60", shut && !hol && "bg-slate-200 md:bg-slate-200 dark:bg-slate-800 md:dark:bg-slate-800", d === picked ? "ring-2 ring-primary" : "hover:bg-muted", d === s.today && "font-bold")}>
                    <span className={cn("md:text-left", d === s.today && "md:flex md:h-6 md:w-6 md:items-center md:justify-center md:rounded-full md:bg-primary md:text-xs md:text-primary-foreground")}>{day}</span>
                    <span className="flex flex-wrap justify-center gap-0.5 md:hidden">{hol && <i className="h-1.5 w-1.5 rounded-sm bg-amber-500" />}{away.slice(0, 3).map((a) => <i key={a.id + d} className={cn("h-1.5 w-1.5 rounded-full", a.status === "approved" ? PART_CHIP[a.part].dot : `border ${PART_CHIP[a.part].wait}`)} />)}</span>
                    <span className="hidden space-y-0.5 text-left md:block">
                      {away.slice(0, 2).map((a) => <span key={a.id + d} className={cn("block truncate rounded px-1 text-[11px] leading-4", a.status === "approved" ? PART_CHIP[a.part].on : PART_CHIP[a.part].wait)}>{a.who}{a.part !== "full" ? ` ${a.part}` : ""}</span>)}
                      {away.length > 2 && <span className="block px-1 text-[11px] text-muted-foreground">+{away.length - 2} more</span>}
                      {hol && <span className="block truncate rounded bg-amber-200 px-1 text-[11px] font-medium leading-4 text-amber-950 dark:bg-amber-900 dark:text-amber-50" data-testid="tc-holiday">{hol}</span>}
                      {shut && <span className="block truncate rounded bg-slate-300 px-1 text-[11px] font-medium leading-4 text-slate-900 dark:bg-slate-600 dark:text-slate-50">Company closed{shut !== "full" ? ` ${shut}` : ""}</span>}
                    </span>
                  </Button>
                );
              })}
            </div>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-primary" />Away</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-sky-500" />Morning</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-violet-500" />Afternoon</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full border border-primary" />Waiting for an answer</span><span><i className="mr-1 inline-block h-2 w-2 rounded bg-amber-300" />Holiday</span><span><i className="mr-1 inline-block h-2 w-2 rounded bg-slate-300" />Company closed</span></p>
          </div>
          <section className="rounded-xl border px-4 md:hidden" data-testid="tc-list">
            <div className="flex min-h-12 items-center border-b py-2"><b className="text-[15px]">{longDate(picked)}</b></div>
            {holidays.get(picked) && <p className="border-b py-2 text-sm">Holiday: {holidays.get(picked)}</p>}
            {closed.has(picked) && <p className="border-b py-2 text-sm">Company closed ({PART_WORD[closed.get(picked)!].toLowerCase()}) <span className="text-xs text-muted-foreground">· {closedSub(picked)}</span></p>}
            {dayList.length === 0 ? <p className="py-4 text-sm text-muted-foreground" data-testid="tc-none">No one is away.</p> : (
              <ul className="divide-y">{dayList.map((a) => <li key={a.id} className="flex min-h-12 items-center justify-between gap-2 py-2 text-sm" data-testid="tc-away"><span>{a.who}</span><span className="text-xs text-muted-foreground">{a.part === "full" ? "Whole day" : PART_WORD[a.part]}{KIND_WORD[a.kind]}{a.status === "pending" ? " · waiting" : ""}</span></li>)}</ul>
            )}
          </section>
        </>
      ) : (
        <section className="overflow-hidden rounded-xl border" data-testid="tc-agenda">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div><h3 className="text-[15px] font-bold">Next 90 days</h3><p className="text-xs text-muted-foreground">Team absences, company closures and public holidays.</p></div>
            <span className="rounded-full border bg-card px-2.5 py-1 text-xs font-semibold tabular-nums"><span className="max-sm:hidden">{MON3[Number(s.today.slice(5, 7)) - 1]} {s.today.slice(0, 4)} – {MON3[Number(agendaTo.slice(5, 7)) - 1]} {agendaTo.slice(0, 4)}</span><span className="sm:hidden">{MON3[Number(s.today.slice(5, 7)) - 1]} – {MON3[Number(agendaTo.slice(5, 7)) - 1]}</span></span>
          </div>
          {agenda.length === 0 ? <p className="border-t p-4 text-sm text-muted-foreground" data-testid="tc-agenda-empty">Nothing coming up.</p> : (
            <div>
              {agendaMonths.map(([ym, days]) => (
                <div key={ym}>
                  <p className="border-y bg-muted/50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{MONTHS[Number(ym.slice(5)) - 1]} {ym.slice(0, 4)}</p>
                  <ul className="divide-y">
                    {days.flatMap((d) => agendaRows(d).map((row) => (
                      <li key={`${d}-${row.key}`} className={cn("flex items-center gap-3 px-4 py-2.5 text-sm", row.kind === "closed" && "bg-muted/40")} data-testid="tc-agenda-day">
                        <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg border bg-card text-center leading-none"><span className="text-[10px] text-muted-foreground">{new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" })}</span><b className="mt-0.5 text-sm tabular-nums">{Number(d.slice(8))}</b></span>
                        <span className="min-w-0 flex-1"><b className="block truncate">{row.title}</b><span className="block truncate text-xs text-muted-foreground">{row.sub}</span></span>
                        <span className="flex shrink-0 flex-wrap justify-end gap-1">{row.chips.map((c) => c === "Holiday" ? <span key={c} className="inline-flex rounded-md bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-900 dark:bg-blue-950 dark:text-blue-100">{c}</span> : <Chip key={c} tone={c === "Waiting" ? "warn" : c === "Away" ? "good" : "plain"}>{c}</Chip>)}</span>
                      </li>
                    )))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </SetupCard>
  );
}
