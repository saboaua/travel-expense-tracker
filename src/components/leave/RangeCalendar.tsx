"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cellInfo, cellLabel, monthGrid, monthTitle, shiftMonth, weekdayHeads, type Bounds, type Cell, type Sel, type YM } from "@/lib/leave/range-calendar";
import type { DayLine, DayPart } from "@/lib/leave/days";
import { cn } from "@/lib/utils";

const SOFT = "hsl(var(--primary) / 0.15)";
const STRONG = "hsl(var(--primary) / 0.32)";
const SHADE = "hsl(var(--muted-foreground) / 0.2)";

/** The fill behind a day number: the selected band (a half day fills only its half), a half closed day, or the hatch of a closed day. */
function paint(c: Cell): React.CSSProperties | undefined {
  if (c.selected) {
    if (!c.counts) return { backgroundColor: "hsl(var(--muted))" };
    if (c.top && c.bottom) return { backgroundColor: SOFT };
    return { backgroundImage: `linear-gradient(to bottom, ${c.top ? STRONG : SOFT} 50%, ${c.bottom ? STRONG : SOFT} 50%)` };
  }
  if (c.closed === "full") return { backgroundImage: `repeating-linear-gradient(135deg, ${SHADE} 0 2px, transparent 2px 6px)` };
  if (c.closed === "am") return { backgroundImage: `linear-gradient(to bottom, ${SHADE} 50%, transparent 50%)` };
  if (c.closed === "pm") return { backgroundImage: `linear-gradient(to bottom, transparent 50%, ${SHADE} 50%)` };
  return undefined;
}

/**
 * One month at a time, 7 columns, 44px day cells. Tap the first day, then the last (see pickDay). Weekends are grey, public holidays have an amber dot,
 * company closed days are hatched (half shaded for a morning or afternoon), and a half day fills the top (morning) or bottom (afternoon) of its cell.
 * `lines` are the days of the current request from requestLines, so what the cells show is what is counted.
 */
export function RangeCalendar({ month, onMonthChange, sel, onPick, today, bounds, holidays, closed, lines, testId = "range-calendar" }: {
  month: YM; onMonthChange: (m: YM) => void; sel: Sel; onPick: (day: string) => void; today: string; bounds?: Bounds;
  holidays: ReadonlySet<string>; closed: ReadonlyMap<string, DayPart>; lines: readonly DayLine[]; testId?: string;
}) {
  const byDate = new Map(lines.map((l) => [l.date, l] as const));
  const heads = weekdayHeads();
  return (
    <div className="rounded-2xl border bg-card p-2" data-testid={testId}>
      <div className="flex items-center justify-between pb-1">
        <Button type="button" variant="outline" size="icon" className="rounded-full" aria-label="Previous month" onClick={() => onMonthChange(shiftMonth(month, -1))} data-testid={`${testId}-prev`}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
        <b className="text-[15px]" aria-live="polite" data-testid={`${testId}-title`}>{monthTitle(month)}</b>
        <Button type="button" variant="outline" size="icon" className="rounded-full" aria-label="Next month" onClick={() => onMonthChange(shiftMonth(month, 1))} data-testid={`${testId}-next`}><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
      </div>
      <div className="grid grid-cols-7" role="row">
        {heads.map((h, i) => <abbr key={i} title={h.long} className="py-1 text-center text-[11px] font-semibold text-muted-foreground no-underline">{h.short}</abbr>)}
      </div>
      <div className="grid grid-cols-7">
        {monthGrid(month).map((d, i) => {
          if (!d) return <span key={`b${i}`} className="h-11" aria-hidden="true" />;
          const c = cellInfo(d, { sel, today, bounds, holidays, closed, line: byDate.get(d) });
          const filled = c.start || c.end;
          const solid = filled && c.counts && c.top && c.bottom;
          return (
            <Button
              key={d} type="button" variant="ghost" disabled={c.disabled} onClick={() => onPick(d)}
              aria-label={cellLabel(c)} aria-pressed={c.selected} data-testid={`${testId}-day-${d}`} data-day={d}
              className={cn(
                "relative h-11 w-full rounded-none p-0 text-[15px] font-semibold hover:bg-transparent",
                c.selected && "hover:bg-transparent", c.closed && !c.selected && "rounded-lg",
                c.start && "rounded-l-full", c.end && "rounded-r-full",
                (c.weekend || c.disabled) && !c.selected && "font-medium text-muted-foreground/60",
                c.selected && !c.counts && "text-muted-foreground/70"
              )}
              style={paint(c)}
            >
              <span className={cn("grid h-9 w-9 place-items-center rounded-full", solid && "bg-primary text-primary-foreground", filled && !solid && "ring-2 ring-primary", c.today && !filled && "ring-1 ring-primary")}>{c.day}</span>
              {c.holiday && <span className="absolute bottom-1 h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />}
            </Button>
          );
        })}
      </div>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 pt-2 text-[11px] font-medium text-muted-foreground" data-testid={`${testId}-legend`}>
        <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />Holiday</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundImage: `repeating-linear-gradient(135deg, ${SHADE} 0 2px, transparent 2px 4px)` }} aria-hidden="true" />Company closed</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-[3px] bg-muted" aria-hidden="true" />Doesn&apos;t count</span>
      </div>
    </div>
  );
}
