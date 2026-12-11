"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Building2, ChevronRight, Users } from "lucide-react";
import { OrgLogo } from "@/components/leave/OrgLogo";
import { SetupCard } from "@/components/ui/setup-card";
import { KindTile, placeLine } from "@/components/schedule/shift-ui";
import { shortDate } from "@/lib/holidays/format";
import { ROLE_LABEL, type Role } from "@/lib/leave/permissions";
import type { MyOrg } from "@/lib/leave/use-leave";
import { canEditSchedule, hoursText, myGlance, shiftHours, timeRange } from "@/lib/schedule/shifts";
import { useSchedule, type ScheduledShift } from "@/lib/schedule/use-schedule";
import { addDaysISO, todayISO } from "@/lib/utils";

const nowHHMM = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "America/Aruba" });

function ShiftLine({ s, day }: { s: ScheduledShift; day?: string }) {
  return (
    <li className="flex min-w-0 items-center gap-3 py-2">
      <KindTile kind={s.kind} className="h-9 w-9" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold leading-tight">{day ? `${day} · ` : ""}{timeRange(s)}</span>
        <span className="block truncate text-[13px] text-muted-foreground">{[placeLine(s), hoursText(shiftHours(s.start_time, s.end_time))].filter(Boolean).join(" · ")}</span>
      </span>
    </li>
  );
}

/**
 * On Home, next to My Time Off: your shifts today and your next ones, and how many people work today. Reads what is published (a manager also sees drafts, which are left out here).
 * A business with no schedule yet shows nothing to employees, and a prompt to the people who can create one.
 */
export function MyScheduleCard({ o: { org, me } }: { o: MyOrg }) {
  const today = todayISO();
  const manager = canEditSchedule(me.role);
  const sched = useSchedule(org.id, today, addDaysISO(today, 13), false);
  const shifts = useMemo(() => sched.shifts.filter((x) => x.published), [sched.shifts]);
  const g = useMemo(() => myGlance(shifts, me.id, today, nowHHMM()), [shifts, me.id, today]);
  if (sched.loading || sched.setup) return null;
  if (shifts.length === 0 && !manager) return null;
  const base = `/business/leave/${org.id}?from=home&tab=schedule`;
  return (
    <SetupCard
      icon={org.logo ? undefined : Building2}
      iconNode={org.logo ? <OrgLogo logo={org.logo} className="h-[30px] w-[30px] border-0 p-0.5" /> : undefined}
      title={`My Schedule · ${org.name}`}
      help={ROLE_LABEL[me.role as Role]}
      end={<Link href={base} aria-label={`${org.name}, schedule`} className="flex items-center gap-1 rounded-lg after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="sched-card-open"><ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" /></Link>}
      className="relative h-full" bodyClassName="flex flex-1 flex-col space-y-0 p-4" data-testid="sched-card-home">
      {shifts.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="sched-card-none">No shifts are scheduled yet. Open the schedule to add them.</p>
      ) : (
        <>
          <div data-testid="sched-card-today">
            <p className="text-xs font-semibold text-muted-foreground">Today</p>
            {g.today.length > 0
              ? <ul className="divide-y">{g.today.map((x) => <ShiftLine key={x.id} s={x} />)}</ul>
              : <p className="py-2 text-[15px] font-semibold">No shift today</p>}
            {g.allDone && <p className="text-[13px] text-muted-foreground">Done for today.</p>}
          </div>
          {g.next.length > 0 && (
            <div className="mt-2 border-t pt-2" data-testid="sched-card-next">
              <p className="text-xs font-semibold text-muted-foreground">Next up</p>
              <ul className="divide-y">{g.next.map((x) => <ShiftLine key={x.id} s={x} day={shortDate(x.shift_date)} />)}</ul>
            </div>
          )}
          {g.today.length === 0 && g.next.length === 0 && <p className="mt-1 text-[13px] text-muted-foreground" data-testid="sched-card-quiet">Nothing for you in the next two weeks.</p>}
          <p className="mt-auto flex items-center gap-1.5 border-t pt-2 text-[13px] text-muted-foreground"><Users className="h-4 w-4" aria-hidden="true" /><span data-testid="sched-card-working">{g.working === 0 ? "Nobody is scheduled today" : `${g.working} ${g.working === 1 ? "person works" : "people work"} today`}</span></p>
        </>
      )}
    </SetupCard>
  );
}

