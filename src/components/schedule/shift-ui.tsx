import { Building2, HardHat, Home, MapPin, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { hoursText, shiftHours, timeRange, type ShiftKind } from "@/lib/schedule/shifts";
import type { ScheduledShift } from "@/lib/schedule/use-schedule";

/** One look for each kind of shift, so the grid, the day list and the form all agree: blue office, violet remote, orange job site. */
export const KIND_UI: Record<ShiftKind, { Icon: LucideIcon; tile: string; card: string }> = {
  office: { Icon: Building2, tile: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200", card: "border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/40" },
  remote: { Icon: Home, tile: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200", card: "border-violet-200 bg-violet-50 dark:border-violet-900 dark:bg-violet-950/40" },
  site: { Icon: HardHat, tile: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200", card: "border-orange-200 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40" },
};

export function KindTile({ kind, className }: { kind: ShiftKind; className?: string }) {
  const { Icon, tile } = KIND_UI[kind];
  return <span aria-hidden="true" className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tile, className)}><Icon className="h-5 w-5" /></span>;
}

/** The line under a shift's name: where it is. A job site also shows its address. */
export const placeLine = (s: Pick<ScheduledShift, "kind" | "place" | "address">) => [s.place, s.kind === "site" ? s.address : null].filter(Boolean).join(" · ");

/** A shift as a card in the day list. Tapping it (managers only) opens the form. */
export function ShiftCard({ s, showWho = true, onOpen }: { s: ScheduledShift; showWho?: boolean; onOpen?: () => void }) {
  const body = (
    <>
      <KindTile kind={s.kind} />
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[15px] font-bold leading-tight">{showWho ? s.who : timeRange(s)}</span>
        <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{showWho ? `${timeRange(s)} · ${hoursText(shiftHours(s.start_time, s.end_time))}` : `${hoursText(shiftHours(s.start_time, s.end_time))}`}</span>
        {placeLine(s) && <span className="mt-0.5 flex items-center gap-1 truncate text-[13px] text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{placeLine(s)}</span></span>}
        {s.notes && <span className="mt-0.5 block text-[13px] text-muted-foreground">{s.notes}</span>}
      </span>
      {!s.published && <span className="shrink-0 rounded-full border border-dashed border-amber-400 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-200">Draft</span>}
    </>
  );
  const cls = cn("flex w-full min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5", KIND_UI[s.kind].card, !s.published && "border-dashed");
  return onOpen
    ? <Button type="button" variant="ghost" onClick={onOpen} className={cn(cls, "h-auto justify-start whitespace-normal font-normal hover:brightness-95 md:h-auto")} data-testid="shift-card">{body}</Button>
    : <div className={cls} data-testid="shift-card">{body}</div>;
}
