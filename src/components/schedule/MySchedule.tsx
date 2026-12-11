"use client";

import Link from "next/link";
import { useMemo } from "react";
import { CalendarRange } from "lucide-react";
import { KIND_UI, placeLine } from "@/components/schedule/shift-ui";
import { shortDate } from "@/lib/holidays/format";
import type { MyOrg } from "@/lib/leave/use-leave";
import { KIND_SHORT, canEditSchedule, hhmm, hoursText, myUpcoming, timeRange, weekStart } from "@/lib/schedule/shifts";
import { useSchedule } from "@/lib/schedule/use-schedule";
import { addDaysISO, cn, todayISO } from "@/lib/utils";

const nowHHMM = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "America/Aruba" });
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" });

/**
 * Your schedule for the time off card on Home. `show` is false while it loads, when the schedule is not set up, and for an employee whose business has published nothing yet;
 * a manager with no shifts still gets the way to add them. Reads what is published (a manager also sees drafts, which are left out here).
 */
export function useMySchedule({ org, me }: MyOrg) {
  const today = todayISO();
  const manager = canEditSchedule(me.role);
  const sched = useSchedule(org.id, weekStart(today), addDaysISO(today, 13), false);
  const shifts = useMemo(() => sched.shifts.filter((x) => x.published), [sched.shifts]);
  const mine = useMemo(() => myUpcoming(shifts, me.id, today, nowHHMM()), [shifts, me.id, today]);
  const empty = shifts.length === 0;
  const show = !sched.loading && !sched.setup && (!empty || manager);
  return { show, empty, manager, today, ...mine };
}
export type MySchedule = ReturnType<typeof useMySchedule>;

/** Beside the time off tile: your next shift, or (for a manager, with nothing planned) the way to add some. */
export function ScheduleTile({ s, href, className }: { s: MySchedule; href: string; className?: string }) {
  const base = "flex min-w-0 items-center gap-3 rounded-xl border bg-muted/30 px-3 py-2.5";
  if (s.empty) {
    return (
      <div className={cn(base, className)} data-testid="sched-card-none">
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200"><CalendarRange className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">No shifts scheduled yet</span><span className="block truncate text-xs text-muted-foreground">Office, remote & on-site</span></span>
        <Link href={href} className="relative z-10 shrink-0 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="sched-card-add">Add shifts ›</Link>
      </div>
    );
  }
  const n = s.next;
  const { Icon, tile } = KIND_UI[n?.kind ?? "office"];
  return (
    <div className={cn(base, className)} data-testid="sched-card-next">
      <span aria-hidden="true" className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", n ? tile : "bg-muted text-muted-foreground")}><Icon className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{n ? `${n.shift_date === s.today ? "Shift today" : "Next shift"} — ${shortDate(n.shift_date)}` : "No shifts coming up"}</span>
        <span className="block truncate text-xs text-muted-foreground">{n ? [KIND_SHORT[n.kind], timeRange(n).replace(/ /g, ""), placeLine(n)].filter(Boolean).join(" · ") : "Nothing for you in the next two weeks"}</span>
      </span>
      {n && <span className="shrink-0 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-semibold text-orange-800 dark:bg-orange-950 dark:text-orange-200" title="Hours in that week" data-testid="sched-card-hours">{hoursText(s.weekHrs).replace(" h", "h")}<span className="hidden sm:inline"> week</span></span>}
    </div>
  );
}

/** Five days from today: a pill for where you work each day, with the hours on a wide screen. */
export function ScheduleStrip({ s }: { s: MySchedule }) {
  if (s.empty) return null;
  const last = s.strip[s.strip.length - 1].date;
  return (
    <div className="mt-4" data-testid="sched-card-strip">
      <p className="mb-2 flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        <span><span className="hidden sm:inline">Schedule · {shortDate(s.today)} – {shortDate(last)}</span><span className="sm:hidden">Upcoming shifts</span></span>
        <span>{s.assigned} {s.assigned === 1 ? "shift" : "shifts"}<span className="hidden sm:inline"> assigned</span></span>
      </p>
      <ul className="grid grid-cols-5 gap-1.5 sm:gap-2">
        {s.strip.map((d) => {
          const first = d.shifts[0];
          const today = d.date === s.today;
          return (
            <li key={d.date} className={cn("min-w-0 rounded-lg border px-1.5 py-1.5 sm:rounded-xl sm:px-2.5 sm:py-2", today && "border-primary/40 bg-primary/5")} data-testid="sched-card-day">
              <p className="flex items-center justify-between gap-1 text-[11px] font-semibold sm:text-xs"><span className="truncate">{dayName(d.date)}</span>{today && <span className="hidden text-primary sm:inline">Today</span>}</p>
              {first ? (
                <>
                  <span className={cn("mt-1 block truncate rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold sm:text-xs", KIND_UI[first.kind].tile)}>{KIND_SHORT[first.kind]}{d.shifts.length > 1 ? ` +${d.shifts.length - 1}` : ""}</span>
                  <span className="mt-1 hidden truncate text-center text-[11px] text-muted-foreground sm:block">{hhmm(first.start_time)}–{hhmm(first.end_time)}</span>
                </>
              ) : <span className="mt-1 block text-center text-[11px] text-muted-foreground sm:text-xs">Off</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
