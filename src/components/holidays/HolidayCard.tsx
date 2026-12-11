"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { CalendarDays, ChevronDown, ChevronRight, ChevronUp, Cloud, Cross, Crown, Drama, Egg, Flag, Gift, Hammer, Lightbulb, PartyPopper, Snowflake, Star, TreePine, type LucideIcon } from "lucide-react";
import { useHolidays } from "@/lib/holidays/use-holidays";
import { useDisplayPrefs } from "@/lib/use-display-prefs";
import { bridgeTip, countdown, longWeekend, themeOf, upcoming, type HolidayEffect, type HolidayIcon } from "@/lib/holidays/card";
import { dayMonth, daysUntil, inDays, longDate, shortDate } from "@/lib/holidays/format";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { useMyOrgs } from "@/lib/leave/use-leave";
import { can } from "@/lib/leave/permissions";
import { SetupCard } from "@/components/ui/setup-card";

const ICONS: Record<HolidayIcon, LucideIcon> = { tree: TreePine, gift: Gift, party: PartyPopper, mask: Drama, flag: Flag, crown: Crown, hammer: Hammer, cross: Cross, egg: Egg, cloud: Cloud, calendar: CalendarDays };
const TONE: Record<string, string> = {
  christmas: "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  newyear: "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
  carnival: "bg-violet-50 text-violet-900 dark:bg-violet-950 dark:text-violet-100",
  national: "bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-100",
  royal: "bg-orange-50 text-orange-900 dark:bg-orange-950 dark:text-orange-100",
  labour: "bg-rose-50 text-rose-900 dark:bg-rose-950 dark:text-rose-100",
  faith: "bg-slate-100 text-slate-900 dark:bg-slate-900 dark:text-slate-100",
  plain: "bg-indigo-50 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100",
};
const CONFETTI = ["bg-blue-500", "bg-amber-400", "bg-emerald-500", "bg-rose-500"];

/** Pieces drifting behind the hero: snow, confetti or rising stars. Positions are fixed so the page renders the same everywhere. */
function Effect({ effect }: { effect: HolidayEffect }) {
  if (effect === "none") return null;
  return (
    <span className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" data-testid="hol-fx">
      {Array.from({ length: 14 }, (_, i) => {
        const style = { left: `${(i * 37 + 5) % 96}%`, top: 0, animationDelay: `${-(i * 0.9).toFixed(1)}s`, animationDuration: `${5 + ((i * 7) % 5)}s` };
        if (effect === "snow") return <Snowflake key={i} className="hol-fall absolute opacity-40" style={{ ...style, width: 11 + (i % 3) * 4, height: 11 + (i % 3) * 4 }} />;
        if (effect === "confetti") return <span key={i} className={cn("hol-fall absolute block h-2.5 w-1.5 rounded-sm", CONFETTI[i % 4])} style={style} />;
        return <Star key={i} className="hol-rise absolute opacity-60" style={{ ...style, top: 0, width: 10 + (i % 3) * 4, height: 10 + (i % 3) * 4 }} />;
      })}
    </span>
  );
}

/** The live hours : minutes : seconds pill; the days are in the badge beside the name. */
function useCountdown(date: string) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return now == null ? null : countdown(date, now);
}
const two = (n: number) => String(n).padStart(2, "0");

/** The next national holiday with a live countdown, the two after it, and the whole list. For the personal and the business dashboard. */
/** The next-holiday hero card. Hidden when the person switched it off in their profile. */
export function HolidayCard() {
  const { holidayCard, holidayStyle } = useDisplayPrefs();
  return holidayCard ? <HolidayCardView full={holidayStyle === "full"} /> : null;
}

function HolidayCardView({ full }: { full: boolean }) {
  const orgs = useMyOrgs();
  const askOrg = orgs.orgs.find((o) => o.me.on_schedule && can(o.me, "request"))?.org.id ?? null; // the business you work for; a person in two picks theirs on the next page
  const h = useHolidays();
  const hid = useId();
  const [all, setAll] = useState(false);
  const list = useMemo(() => upcoming(h.rows, h.today), [h.rows, h.today]);
  const days = useMemo(() => new Set(h.rows.map((r) => r.date)), [h.rows]);
  const tip = useMemo(() => bridgeTip(days, h.today), [days, h.today]);
  const nextDate = list[0]?.date ?? "";
  const c = useCountdown(nextDate);
  if (h.loading || h.setup) return null;
  if (list.length === 0) {
    return (
      <SetupCard icon={CalendarDays} title="National holidays" help="Add your country's holidays to see the next one here." data-testid="holiday-card-empty" bodyClassName="space-y-0 p-0">
        <Link href="/personal/holidays" className="flex min-h-14 items-center justify-between gap-2 px-4 text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          <span>Add holidays</span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      </SetupCard>
    );
  }
  const [next, ...rest] = list;
  const theme = themeOf(next.name);
  const Icon = ICONS[theme.icon];
  const isToday = next.date === h.today;
  const run = longWeekend(next.date, days);
  const follow = rest.slice(0, 2);
  return (
    <section aria-labelledby={hid} className="overflow-hidden rounded-2xl border bg-card shadow-sm" data-testid="holiday-card">
      <div className={cn("relative px-4 py-4", TONE[theme.key] ?? TONE.plain)} data-testid="hol-hero" data-theme={theme.key}>
        <Effect effect={theme.effect} />
        <div className="relative flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex h-[76px] w-[76px] shrink-0 flex-col items-center justify-center rounded-2xl border border-current/15 bg-background/80 text-foreground" data-testid="hol-badge">
            {isToday ? <><Icon className="h-6 w-6" aria-hidden="true" /><span className="mt-0.5 text-xs font-semibold">Today</span></> : <><b className="text-3xl font-extrabold leading-none tabular-nums" data-testid="hol-days">{c?.days ?? "–"}</b><span className="mt-1 text-xs font-semibold">{c?.days === 1 ? "day left" : "days left"}</span></>}
          </div>
          <div className="min-w-0 flex-1 basis-40">
            <p className="flex items-center gap-1.5 text-xs font-semibold"><Icon className="h-4 w-4" aria-hidden="true" /><span id={hid}>{isToday ? "Today" : "Next holiday"}</span></p>
            <p className="mt-0.5 text-xl font-extrabold leading-tight" data-testid="hol-name">{next.name}</p>
            <p className="mt-0.5 text-sm" data-testid="hol-when">{longDate(next.date)}{run ? ` · long weekend, ${run} days` : ""}</p>
          </div>
          {isToday
            ? <span className="shrink-0 rounded-full bg-background/80 px-3 py-1.5 text-sm font-bold text-foreground" data-testid="hol-today">Enjoy the day off</span>
            : <span role="timer" aria-label="Time until the holiday" className="shrink-0 whitespace-nowrap rounded-full bg-background/80 px-3 py-1.5 text-sm font-bold tabular-nums text-foreground" data-testid="hol-timer"><span data-testid="hol-hours">{c?.hours ?? "–"}</span>h : <span data-testid="hol-minutes">{c ? two(c.minutes) : "––"}</span>m : <span data-testid="hol-seconds">{c ? two(c.seconds) : "––"}</span>s</span>}
        </div>
      </div>
      {full && follow.length > 0 && (
        <ul className="px-4" data-testid="hol-next">
          {follow.map((x, i) => { const I = ICONS[themeOf(x.name).icon]; return (
            <li key={`${x.date}${x.name}`} className={cn("flex min-h-11 items-center gap-3 py-2 text-sm", i > 0 && "border-t")}>
              <I className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-semibold">{x.name}</span>
              <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground"><b className="font-semibold text-foreground">{shortDate(x.date)}</b> · {inDays(daysUntil(h.today, x.date))}</span>
            </li>
          ); })}
        </ul>
      )}
      {full && tip && (
        <div className="mx-4 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-blue-50 p-3 text-[13px] leading-snug text-blue-900 dark:bg-blue-950 dark:text-blue-100" data-testid="hol-tip">
          <Lightbulb className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 basis-48"><b>{tip.totalDays}-day streak:</b> Take {dayMonth(tip.from)}{tip.from === tip.to ? "" : ` – ${dayMonth(tip.to)}`} off ({tip.vacationDays} vacation {tip.vacationDays === 1 ? "day" : "days"}) to stay off {dayMonth(tip.start)} – {dayMonth(tip.end)}.</span>
          {askOrg && <Link href={`/business/leave/${askOrg}?tab=timeoff&ask_from=${tip.from}&ask_to=${tip.to}`} className={buttonVariants({ size: "sm", className: "h-9 shrink-0 px-3.5" })} data-testid="hol-request">Request {tip.vacationDays} {tip.vacationDays === 1 ? "day" : "days"}</Link>}
        </div>
      )}
      <Button type="button" variant="ghost" className="h-auto min-h-11 w-full justify-between rounded-none border-t px-4 font-medium text-primary hover:text-primary md:h-auto" aria-expanded={all} onClick={() => setAll(!all)} data-testid="hol-all-btn">
        <span>{all ? "Show less" : `See all (${list.length} holidays)`}</span>{all ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
      </Button>
      {all && (
        <div className="px-4 pb-2" data-testid="hol-all">
          <ul>
            {list.map((x, i) => { const I = ICONS[themeOf(x.name).icon]; return (
              <li key={`${x.date}${x.name}`} className={cn("flex min-h-11 items-center gap-3 py-2 text-sm", i > 0 && "border-t")}>
                <I className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">{x.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{shortDate(x.date)}{x.date.slice(0, 4) !== h.today.slice(0, 4) ? ` ${x.date.slice(0, 4)}` : ""}</span>
              </li>
            ); })}
          </ul>
          <Link href="/personal/holidays" className="flex min-h-11 items-center justify-between border-t text-sm font-medium text-primary" data-testid="hol-manage">Add, import or remove holidays <ChevronRight className="h-4 w-4" aria-hidden="true" /></Link>
        </div>
      )}
    </section>
  );
}
