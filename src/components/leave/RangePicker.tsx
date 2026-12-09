"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { Field } from "@/components/leave/parts";
import { RangeCalendar } from "@/components/leave/RangeCalendar";
import { hasMiddle, type DayLine, type DayPart } from "@/lib/leave/days";
import { fieldDay, longDay, phaseOf, pickDay, ymOf, type Bounds, type YM } from "@/lib/leave/range-calendar";
import { cn } from "@/lib/utils";

const OPTIONS = {
  one: [{ id: "full", label: "Whole day" }, { id: "am", label: "Morning" }, { id: "pm", label: "Afternoon" }],
  many: [{ id: "full", label: "Whole days" }, { id: "am", label: "Mornings" }, { id: "pm", label: "Afternoons" }],
};

/** One part-of-day choice: a one-tap segmented control, wrapped so the old data-testid still marks it. */
function PartChoice({ label, hint, value, onChange, testId, many = false }: { label: string; hint?: string; value: DayPart; onChange: (v: DayPart) => void; testId?: string; many?: boolean }) {
  return (
    <div data-testid={testId}>
      <p className="mb-1 flex items-baseline justify-between gap-2 text-xs text-muted-foreground"><span className="font-semibold">{label}</span>{hint && <span>{hint}</span>}</p>
      <Tabs label={label} semantics="group" fullWidth value={value} onChange={(v) => onChange(v as DayPart)} options={many ? OPTIONS.many : OPTIONS.one} testIdPrefix={testId ? `${testId}-opt` : undefined} />
    </div>
  );
}

/**
 * The date part of every time off form: a From and a To field above a range calendar, then (once there is a range) the part of the day for the first day,
 * the days in between and the last day. The caller keeps the values and the day count (`lines` from requestLines).
 * `testPrefix` keeps the old hooks: `${p}-from`, `${p}-to`, `${p}-part`, `${p}-fpart`, `${p}-tpart`, `${p}-mpart`.
 */
export function RangePicker({ idPrefix, testPrefix, from, to, fromPart, toPart, midPart, onRange, onFromPart, onToPart, onMidPart, today, bounds, holidays, closed, lines, showMid = true }: {
  idPrefix: string; testPrefix: string;
  from: string; to: string; fromPart: DayPart; toPart: DayPart; midPart: DayPart;
  onRange: (from: string, to: string) => void; onFromPart: (p: DayPart) => void; onToPart: (p: DayPart) => void; onMidPart: (p: DayPart) => void;
  today: string; bounds?: Bounds; holidays: ReadonlySet<string>; closed: ReadonlyMap<string, DayPart>; lines: readonly DayLine[]; showMid?: boolean;
}) {
  const [month, setMonth] = useState<YM>(() => ymOf(from || bounds?.min || today));
  const phase = phaseOf({ from, to });
  const single = !!from && (!to || to === from);
  const end = to || from;
  const field = (which: "from" | "to") => {
    const value = which === "from" ? from : to;
    const active = which === "from" ? phase === "empty" : phase === "awaiting";
    const text = value ? fieldDay(value) : which === "from" ? "Pick a day" : from ? "Same day" : "Optional";
    return (
      <Field id={`${idPrefix}-${which}`} label={which === "from" ? "From" : "To"}>
        <Button
          id={`${idPrefix}-${which}`} type="button" variant="outline" aria-label={`${which === "from" ? "From" : "To"}: ${value ? longDay(value) : text}`}
          onClick={() => { const v = value || from; if (v) setMonth(ymOf(v)); }} data-testid={`${testPrefix}-${which}`} data-value={value}
          className={cn("h-12 w-full justify-start rounded-xl px-3 text-[15px] font-bold", !value && "font-medium text-muted-foreground", active && "border-primary bg-primary/5 ring-2 ring-primary")}
        >{text}</Button>
      </Field>
    );
  };
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">{field("from")}{field("to")}</div>
      <RangeCalendar month={month} onMonthChange={setMonth} sel={{ from, to }} bounds={bounds} today={today} holidays={holidays} closed={closed} lines={lines}
        onPick={(day) => { const n = pickDay({ from, to }, day, bounds); if (n.from !== from || n.to !== to) onRange(n.from, n.to); }} testId={`${testPrefix}-calendar`} />
      <p className="text-center text-xs text-muted-foreground">Tap the first day, then the last day. Tap the same day twice for one day.</p>
      {from && (single
        ? <PartChoice label={`Part of the day · ${fieldDay(from)}`} value={fromPart} onChange={onFromPart} testId={`${testPrefix}-part`} />
        : (
          <div className="space-y-3" data-testid={`${testPrefix}-parts`}>
            <PartChoice label={`First day · ${fieldDay(from)}`} value={fromPart} onChange={onFromPart} testId={`${testPrefix}-fpart`} />
            {showMid && hasMiddle(from, end) && <PartChoice label="Days in between" hint="Every day between the first and last" many value={midPart} onChange={onMidPart} testId={`${testPrefix}-mpart`} />}
            <PartChoice label={`Last day · ${fieldDay(end)}`} value={toPart} onChange={onToPart} testId={`${testPrefix}-tpart`} />
          </div>
        ))}
    </div>
  );
}
