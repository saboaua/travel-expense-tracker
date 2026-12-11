"use client";

import { useMemo, useState } from "react";
import { CalendarRange, ChevronLeft, ChevronRight, Copy, Lock, Plus, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Tabs } from "@/components/ui/tabs";
import { ToggleChip } from "@/components/ui/chip";
import { Msg } from "@/components/leave/parts";
import { ShiftSheet } from "@/components/schedule/ShiftSheet";
import { KIND_UI, KindTile, ShiftCard, placeLine } from "@/components/schedule/shift-ui";
import { createClient } from "@/lib/supabase/client";
import { dayMonth, shortDate } from "@/lib/holidays/format";
import { useTeam } from "@/lib/leave/use-team";
import type { OrgState } from "@/lib/leave/use-leave";
import { OFF_LABEL, canEditSchedule, dayShifts, hoursText, offMap, timeRange, unpublishedCount, weekDays, weekHours, weekStart } from "@/lib/schedule/shifts";
import { scheduleMessage, useSchedule, type ScheduledShift } from "@/lib/schedule/use-schedule";
import { addDaysISO } from "@/lib/utils";
import { cn } from "@/lib/utils";

const DAY3 = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
type Open = { shift?: ScheduledShift; date: string; memberId?: string };

/**
 * The work schedule of a business: who works when, and where (office, remote or a job site).
 * Owners, HR and approvers add, change, publish and copy shifts; everyone else reads what is published. Days people are off (from Time off) show on it,
 * and nobody can be scheduled on a day they are off. Phones show one day at a time; wide screens show the week as a grid.
 */
export function ScheduleTab({ s }: { s: OrgState }) {
  const me = s.me!;
  const manager = canEditSchedule(me.role);
  const [start, setStart] = useState(() => weekStart(s.today));
  const days = useMemo(() => weekDays(start), [start]);
  const end = days[6];
  const [day, setDay] = useState(days.includes(s.today) ? s.today : start);
  const [mode, setMode] = useState<"all" | "mine">("all");
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const sched = useSchedule(s.org!.id, start, end, manager);
  const team = useTeam(s.org!.id, start, end);
  const off = useMemo(() => offMap(team.rows.map((r) => ({ member_id: r.member_id, from_date: r.from_date, to_date: r.to_date, kind: r.kind, status: r.status }))), [team.rows]);
  const closed = useMemo(() => new Set(s.closed.filter((c) => c.part === "full" && c.closed_date >= start && c.closed_date <= end).map((c) => c.closed_date)), [s.closed, start, end]);
  const holidays = useMemo(() => new Map(s.holidays.filter((h) => h.holiday_date >= start && h.holiday_date <= end).map((h) => [h.holiday_date, h.name])), [s.holidays, start, end]);
  const shown = useMemo(() => (mode === "mine" ? sched.shifts.filter((x) => x.member_id === me.id) : sched.shifts), [sched.shifts, mode, me.id]);
  const drafts = unpublishedCount(sched.shifts);
  const hours = useMemo(() => weekHours(sched.shifts), [sched.shifts]);
  const canCopy = manager && s.features.schedule_tools;

  const go = (weeks: number) => { const n = addDaysISO(start, weeks * 7); setStart(n); setDay(n <= s.today && s.today <= addDaysISO(n, 6) ? s.today : n); setNote(null); setError(null); };
  const today = () => { setStart(weekStart(s.today)); setDay(s.today); };

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, done: string) {
    setBusy(true); setError(null); setNote(null);
    const r = await fn();
    setBusy(false);
    if (r.error) return setError(scheduleMessage(r.error.message));
    setNote(done);
    await sched.reload();
  }
  const publish = () => run(() => createClient().rpc("schedule_publish", { p_org: s.org!.id, p_from: start, p_to: end, p_publish: true }), "Published. Everyone in the business can see this week.");
  const copyNext = () => run(() => createClient().rpc("schedule_copy_week", { p_org: s.org!.id, p_from: start, p_to: addDaysISO(start, 7) }), "Copied to next week as drafts. Open next week to check it, then publish.");

  const offOn = (member: string, date: string) => off.get(member)?.get(date);
  const offToday = (date: string) => [...off.entries()].filter(([, m]) => m.has(date)).map(([id, m]) => ({ id, kind: m.get(date)! }));
  const nameOf = (id: string) => sched.people.find((p) => p.member_id === id)?.who ?? team.rows.find((r) => r.member_id === id)?.who ?? "Someone";
  const range = `${dayMonth(start)} – ${dayMonth(end)}`;
  const add = (date: string, memberId?: string) => manager && setOpen({ date, memberId });

  if (sched.setup) return <EmptyState icon={CalendarRange} tone="projects" title="Schedule is not set up yet" testId="sched-setup">The owner needs to run supabase/migration_schedule_1.sql in the Supabase SQL Editor.</EmptyState>;

  const dayList = (date: string) => {
    const list = dayShifts(shown, date);
    const away = mode === "all" ? offToday(date) : [];
    return (
      <div className="space-y-2" data-testid="sched-day-list">
        {closed.has(date) && <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-100">The business is closed.</p>}
        {holidays.get(date) && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">{holidays.get(date)}</p>}
        {list.map((x) => <ShiftCard key={x.id} s={x} showWho={mode === "all"} onOpen={manager ? () => setOpen({ shift: x, date: x.shift_date }) : undefined} />)}
        {list.length === 0 && !sched.loading && <p className="rounded-xl bg-muted/50 p-3 text-center text-sm text-muted-foreground" data-testid="sched-empty-day">{mode === "mine" ? "You have no shifts this day." : "No shifts this day."}</p>}
        {away.length > 0 && (
          <p className="text-[13px] text-muted-foreground" data-testid="sched-off"><b className="font-semibold text-foreground">Off:</b> {away.map((a) => `${nameOf(a.id)} (${OFF_LABEL[a.kind].toLowerCase()})`).join(", ")}</p>
        )}
        {manager && <Button type="button" variant="tint" className="h-11 w-full gap-2" onClick={() => add(date)} data-testid="sched-add"><Plus className="h-4 w-4" aria-hidden="true" />Add a shift</Button>}
      </div>
    );
  };

  return (
    <div className="space-y-3" data-testid="leave-schedule-tab">
      <Msg error={error} note={note} testId="sched" />
      <SetupCard icon={CalendarRange} title="Schedule" help={range} data-testid="sched-card"
        end={<HeaderChip>{shown.length === 0 ? "No shifts" : `${shown.length} ${shown.length === 1 ? "shift" : "shifts"}`}</HeaderChip>} bodyClassName="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="icon" aria-label="Previous week" onClick={() => go(-1)} data-testid="sched-prev"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
          <Button type="button" variant="outline" className="h-11 px-4" onClick={today} data-testid="sched-today">Today</Button>
          <Button type="button" variant="outline" size="icon" aria-label="Next week" onClick={() => go(1)} data-testid="sched-next"><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
          <Tabs className="ml-auto" label="Whose shifts" semantics="group" size="sm" value={mode} onChange={(v) => setMode(v as typeof mode)} options={[{ id: "all", label: "Everyone" }, { id: "mine", label: "My shifts" }]} testIdPrefix="sched-mode" />
        </div>

        {manager && (
          <div className="space-y-2">
            {drafts > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-amber-50 p-3 text-[13px] text-amber-950 dark:bg-amber-950 dark:text-amber-50" data-testid="sched-drafts">
                <span className="min-w-0 flex-1 basis-48"><b>{drafts} {drafts === 1 ? "shift is a draft" : "shifts are drafts"}.</b> {"Employees can't see drafts yet."}</span>
                <Button type="button" className="h-10 gap-2" disabled={busy} onClick={() => void publish()} data-testid="sched-publish"><Send className="h-4 w-4" aria-hidden="true" />Publish week</Button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" className="h-11 gap-2" onClick={() => add(days.includes(day) ? day : start)} data-testid="sched-add-top"><Plus className="h-4 w-4" aria-hidden="true" />Add shift</Button>
              <Button type="button" variant="outline" className="h-11 gap-2" disabled={busy || !canCopy || sched.shifts.length === 0} onClick={() => void copyNext()} data-testid="sched-copy">
                {canCopy ? <Copy className="h-4 w-4" aria-hidden="true" /> : <Lock className="h-4 w-4" aria-hidden="true" />}Copy to next week
              </Button>
            </div>
            {!canCopy && <p className="text-xs text-muted-foreground" data-testid="sched-copy-pro">Copying a week is part of Business Pro.</p>}
          </div>
        )}

        {mode === "mine" ? (
          <div className="space-y-3" data-testid="sched-mine">
            {days.map((d, i) => { const list = dayShifts(shown, d); return list.length === 0 ? null : (
              <div key={d} className="space-y-1.5"><p className="text-sm font-bold">{DAY3[i]} {shortDate(d).slice(4)}{d === s.today && <span className="ml-2 text-xs font-semibold text-primary">Today</span>}</p>{list.map((x) => <ShiftCard key={x.id} s={x} showWho={false} onOpen={manager ? () => setOpen({ shift: x, date: x.shift_date }) : undefined} />)}</div>
            ); })}
            {shown.length === 0 && !sched.loading && <p className="rounded-xl bg-muted/50 p-3 text-center text-sm text-muted-foreground" data-testid="sched-mine-empty">You have no shifts this week.</p>}
          </div>
        ) : (
          <>
            <div className="space-y-3 lg:hidden">
              <div className="grid grid-cols-7 gap-1" role="group" aria-label="Day of the week">
                {days.map((d, i) => (
                  <ToggleChip key={d} on={d === day} onClick={() => setDay(d)} aria-label={shortDate(d)} className="min-h-14 flex-col gap-0 rounded-xl px-0 text-xs" data-testid={`sched-day-${i}`}>
                    <span>{DAY3[i]}</span><b className="text-base leading-tight">{Number(d.slice(8))}</b>
                    <span className={cn("mt-0.5 h-1.5 w-1.5 rounded-full", dayShifts(sched.shifts, d).length > 0 ? (d === day ? "bg-primary-foreground" : "bg-primary") : "bg-transparent")} aria-hidden="true" />
                  </ToggleChip>
                ))}
              </div>
              <p className="text-sm font-bold">{shortDate(day)}{day === s.today && <span className="ml-2 text-xs font-semibold text-primary">Today</span>}</p>
              {dayList(day)}
            </div>

            <div className="hidden overflow-x-auto lg:block" data-testid="sched-grid">
              <table className="w-full min-w-[820px] table-fixed border-separate border-spacing-0 text-sm">
                <thead>
                  <tr>
                    <th className="w-40 border-b py-2 pr-2 text-left text-xs font-semibold text-muted-foreground">Person</th>
                    {days.map((d, i) => (
                      <th key={d} className={cn("border-b px-1 py-2 text-left text-xs font-semibold", d === s.today ? "text-primary" : "text-muted-foreground")}>{DAY3[i]} {Number(d.slice(8))}{closed.has(d) ? " · Closed" : holidays.has(d) ? " · Holiday" : ""}</th>
                    ))}
                    <th className="w-16 border-b py-2 pl-2 text-right text-xs font-semibold text-muted-foreground">Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const ids = new Set<string>(manager ? sched.people.map((p) => p.member_id) : []);
                    for (const x of sched.shifts) ids.add(x.member_id);
                    const rows = [...ids].map((id) => ({ id, who: sched.people.find((p) => p.member_id === id)?.who ?? sched.shifts.find((x) => x.member_id === id)?.who ?? "" })).sort((a, b) => a.who.localeCompare(b.who));
                    return rows.map((p) => (
                      <tr key={p.id} data-testid="sched-row">
                        <th scope="row" className="truncate border-b py-2 pr-2 text-left align-top text-sm font-semibold">{p.who}</th>
                        {days.map((d) => {
                          const cell = sched.shifts.filter((x) => x.member_id === p.id && x.shift_date === d).sort((a, b) => (a.start_time < b.start_time ? -1 : 1));
                          const reason = offOn(p.id, d);
                          return (
                            <td key={d} className="border-b px-1 py-1.5 align-top">
                              <div className="space-y-1">
                                {reason && <span className="block rounded-lg bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground">{OFF_LABEL[reason]}</span>}
                                {cell.map((x) => {
                                  const inner = <><span className="flex items-center gap-1 font-bold">{(() => { const I = KIND_UI[x.kind].Icon; return <I className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />; })()}{timeRange(x)}</span>{placeLine(x) && <span className="block truncate font-normal opacity-80">{placeLine(x)}</span>}</>;
                                  const cls = cn("block w-full rounded-lg border px-2 py-1 text-left text-xs", KIND_UI[x.kind].card, !x.published && "border-dashed");
                                  return manager
                                    ? <Button key={x.id} type="button" variant="ghost" onClick={() => setOpen({ shift: x, date: d })} className={cn(cls, "h-auto justify-start whitespace-normal md:h-auto")} data-testid="grid-shift" aria-label={`${p.who}, ${timeRange(x)}${x.published ? "" : ", draft"}`}>{inner}</Button>
                                    : <div key={x.id} className={cls} data-testid="grid-shift">{inner}</div>;
                                })}
                                {manager && !reason && <Button type="button" variant="ghost" onClick={() => add(d, p.id)} aria-label={`Add a shift for ${p.who} on ${shortDate(d)}`} className="h-7 w-full text-muted-foreground/50 hover:text-primary md:h-7" data-testid="grid-add"><Plus className="h-3.5 w-3.5" aria-hidden="true" /></Button>}
                              </div>
                            </td>
                          );
                        })}
                        <td className="border-b py-2 pl-2 text-right align-top text-xs font-semibold tabular-nums text-muted-foreground">{hours.get(p.id) ? hoursText(hours.get(p.id)!) : "–"}</td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
              {sched.shifts.length === 0 && !sched.loading && <p className="mt-3 rounded-xl bg-muted/50 p-3 text-center text-sm text-muted-foreground" data-testid="sched-empty">{manager ? "No shifts this week yet. Add the first one." : "Nothing has been published for this week yet."}</p>}
            </div>
          </>
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-xs text-muted-foreground" aria-label="Key">
          {(["office", "remote", "site"] as const).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><KindTile kind={k} className="h-5 w-5 rounded-md [&_svg]:h-3 [&_svg]:w-3" />{k === "office" ? "Office" : k === "remote" ? "Remote" : "Job site"}</span>)}
          {manager && <span>Dashed = draft</span>}
        </div>
      </SetupCard>

      {open && manager && (
        <ShiftSheet orgId={s.org!.id} userId={me.user_id} people={sched.people} shifts={sched.shifts} off={off} weekStartDate={start} shift={open.shift} date={open.date} memberId={open.memberId}
          onClose={() => setOpen(null)} onSaved={(m) => { setOpen(null); setNote(m); setError(null); void sched.reload(); }} />
      )}
    </div>
  );
}
