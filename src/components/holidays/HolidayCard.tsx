"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { CalendarDays, ChevronDown, ChevronRight, ChevronUp, Cloud, Cross, Crown, Drama, Egg, Flag, Gift, Hammer, Lightbulb, PartyPopper, Snowflake, Star, TreePine, type LucideIcon } from "lucide-react";
import { useHolidays } from "@/lib/holidays/use-holidays";
import { useDisplayPrefs } from "@/lib/use-display-prefs";
import { bridgeTip, countdown, longWeekend, themeOf, upcoming, type HolidayEffect, type HolidayIcon } from "@/lib/holidays/card";
import { dayMonth, daysUntil, inDays, longDate, shortDate } from "@/lib/holidays/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
        if (effect === "snow") return <Snowflake key={i} className="hol-fall absolute opacity-60" style={{ ...style, width: 11 + (i % 3) * 4, height: 11 + (i % 3) * 4 }} />;
        if (effect === "confetti") return <span key={i} className={cn("hol-fall absolute block h-2.5 w-1.5 rounded-sm", CONFETTI[i % 4])} style={style} />;
        return <Star key={i} className="hol-rise absolute opacity-60" style={{ ...style, top: 0, width: 10 + (i % 3) * 4, height: 10 + (i % 3) * 4 }} />;
      })}
    </span>
  );
}

function Timer({ date }: { date: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const c = now == null ? null : countdown(date, now);
  const box = (v: number | null, label: string, id: string) => (
    <div className="flex-1 rounded-xl bg-background/80 py-2 text-center text-foreground">
      <b className="block text-2xl font-semibold leading-tight tabular-nums" data-testid={id}>{v == null ? "–" : v}</b>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </div>
  );
  return (
    <div className="flex gap-2" role="timer" aria-label="Time until the holiday">
      {box(c?.days ?? null, "days", "hol-days")}{box(c?.hours ?? null, "hours", "hol-hours")}{box(c?.minutes ?? null, "min", "hol-minutes")}{box(c?.seconds ?? null, "sec", "hol-seconds")}
    </div>
  );
}

/** The next national holiday with a live countdown, the two after it, and the whole list. For the personal and the business dashboard. */
/** The next-holiday hero card. Hidden when the person switched it off in their profile. */
export function HolidayCard() {
  const { holidayCard } = useDisplayPrefs();
  return holidayCard ? <HolidayCardView /> : null;
}

function HolidayCardView() {
  const h = useHolidays();
  const hid = useId();
  const [all, setAll] = useState(false);
  const list = useMemo(() => upcoming(h.rows, h.today), [h.rows, h.today]);
  const days = useMemo(() => new Set(h.rows.map((r) => r.date)), [h.rows]);
  const tip = useMemo(() => bridgeTip(days, h.today), [days, h.today]);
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
      <div className={cn("relative px-4 pb-4 pt-4", TONE[theme.key] ?? TONE.plain)} data-testid="hol-hero" data-theme={theme.key}>
        <Effect effect={theme.effect} />
        <div className="relative">
          <p className="flex items-center gap-1.5 text-xs font-medium"><Icon className="h-4 w-4" aria-hidden="true" /><span id={hid}>{isToday ? "Today" : "Next holiday"}</span></p>
          <p className="mt-0.5 text-xl font-semibold" data-testid="hol-name">{next.name}</p>
          <p className="mb-3 text-sm" data-testid="hol-when">{longDate(next.date)}{run ? ` · long weekend, ${run} days` : ""}</p>
          {isToday ? <p className="rounded-xl bg-background/80 py-3 text-center text-base font-semibold text-foreground" data-testid="hol-today">Enjoy the day off</p> : <Timer date={next.date} />}
        </div>
      </div>
      {follow.length > 0 && (
        <ul className="px-4" data-testid="hol-next">
          {follow.map((x, i) => { const I = ICONS[themeOf(x.name).icon]; return (
            <li key={`${x.date}${x.name}`} className={cn("flex min-h-11 items-center gap-3 py-2 text-sm", i > 0 && "border-t")}>
              <I className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{x.name}</span>
              <span className="shrink-0 text-right text-xs text-muted-foreground">{shortDate(x.date)}<span className="block">{inDays(daysUntil(h.today, x.date))}</span></span>
            </li>
          ); })}
        </ul>
      )}
      {tip && (
        <p className="mx-4 mb-3 flex items-start gap-2 rounded-xl bg-blue-50 p-3 text-[13px] leading-snug text-blue-900 dark:bg-blue-950 dark:text-blue-100" data-testid="hol-tip">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Take {dayMonth(tip.from)}{tip.from === tip.to ? "" : ` to ${dayMonth(tip.to)}`} off: {tip.vacationDays} vacation {tip.vacationDays === 1 ? "day gives" : "days give"} you {tip.totalDays} days in a row, {dayMonth(tip.start)} to {dayMonth(tip.end)}.</span>
        </p>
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
