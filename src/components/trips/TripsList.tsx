"use client";

import { Tabs } from "@/components/ui/tabs";
import { Money } from "@/components/ui/money";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarCheck, CalendarPlus, Check, CheckSquare, CloudOff, ChevronRight, BedDouble, Layers, Plane, RefreshCw, Search, X, type LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { cn, formatCurrency, formatDateRange } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { applyRows, isRowSave, waitingRowIds } from "@/lib/row-outbox";
import { SYNCED_EVENT } from "@/lib/outbox";
import { useOutbox } from "@/lib/use-outbox";
import { FlightLine } from "@/components/flights/FlightLine";
import { OfflineNotice } from "@/components/OfflineNotice";
import { CalendarSheet } from "@/components/trips/CalendarSheet";
import { MARK_EVENT, markState, readMark, type CalendarMark, type MarkState } from "@/lib/trip-calendar";
import { groupCompletedByYear, matchesQuery, phaseLabel, sortActive, tripPhase, type ListTrip, type Phase } from "@/lib/trips-list";

type Tab = "active" | "completed" | "all";

const PHASE_CHIP: Record<Phase, string> = {
  ongoing: "border-primary/25 bg-primary/10 text-primary",
  upcoming: "border-primary/25 bg-primary/10 text-primary",
  ended: "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
  completed: "border-border bg-muted text-muted-foreground",
};

const CAL_STYLE: Record<MarkState, { label: string; className: string; Icon: typeof CalendarPlus }> = {
  none: { label: "Calendar", className: "", Icon: CalendarPlus },
  added: { label: "Added", className: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300", Icon: CalendarCheck },
  changed: { label: "Update", className: "border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300", Icon: RefreshCw },
};

/** Calendar button on a trip row: Calendar → Added, or Update once the trip's dates or place change. */
function CalendarButton({ trip, mark, onOpen }: { trip: ListTrip; mark: CalendarMark | null; onOpen: () => void }) {
  const state = markState(trip, mark);
  const { label, className, Icon } = CAL_STYLE[state];
  const aria = state === "none" ? `Add ${trip.name} to calendar` : state === "added" ? `${trip.name} is in your calendar` : `${trip.name} changed, update calendar`;
  return (
    <Button type="button" variant="tint" onClick={onOpen} aria-label={aria} className={cn("pointer-events-auto relative z-10 h-11 gap-1.5 rounded-full pl-3 pr-3.5 text-xs font-semibold md:h-11", className)}>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      {label}
    </Button>
  );
}

function TripRow({
  trip,
  today,
  waiting = false,
  unsent = false,
  mark = null,
  onCalendar,
}: {
  trip: ListTrip;
  today: string;
  waiting?: boolean;
  unsent?: boolean;
  mark?: CalendarMark | null;
  onCalendar?: (trip: ListTrip) => void;
}) {
  const phase = tripPhase(trip, today);
  // A trip that has not reached the server has no page of its own yet
  // Upcoming and in-progress trips that are already saved can go to the phone's calendar
  const canCalendar = !unsent && !!onCalendar && (phase === "upcoming" || phase === "ongoing");
  const done = phase === "completed";
  const row = (
    <div className="pointer-events-none relative flex items-center gap-3 border-t px-4 py-3 transition-colors group-first:border-0 group-hover:bg-accent/40 group-has-[a:focus-visible]:ring-2 group-has-[a:focus-visible]:ring-inset group-has-[a:focus-visible]:ring-primary">
      <IconTile tone={done ? "savings" : "travel"} className="h-[34px] w-[34px] !rounded-[10px]">{done ? <Check className="h-[17px] w-[17px]" /> : <Plane className="h-[17px] w-[17px]" />}</IconTile>
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[15px] font-bold leading-snug">{trip.name}</h3>
        <p className="truncate text-[13px] text-muted-foreground">{[trip.destination, formatDateRange(trip.start_date, trip.end_date)].filter(Boolean).join(" · ")}</p>
        {waiting && <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-amber-600"><CloudOff className="h-3.5 w-3.5" aria-hidden="true" /> Waiting to sync</p>}
        <div className="space-y-0.5 text-xs text-muted-foreground empty:hidden">
          {trip.flight && <FlightLine flight={trip.flight} />}
          {trip.hotel && (
            <p className="flex items-center gap-1.5" data-testid="trip-hotel-line">
              <BedDouble className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{trip.hotel}</span>
            </p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold", PHASE_CHIP[phase])}>{phaseLabel(trip, today)}</span>
        <span className="text-[13px] font-bold tabular-nums"><Money amount={trip.total} currency="USD" /></span>
        <span className="text-xs text-muted-foreground">{trip.count} expense{trip.count !== 1 ? "s" : ""}</span>
      </div>
      {canCalendar && <CalendarButton trip={trip} mark={mark} onOpen={() => onCalendar?.(trip)} />}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </div>
  );
  if (unsent) return <div className="group block [&>div]:pointer-events-auto">{row}</div>;
  // The whole row opens the trip; the calendar button sits above the link so it is its own control (no button inside a link)
  return (
    <div className="group relative">
      <Link href={`/trips/${trip.id}`} aria-label={`Open ${trip.name}`} className="absolute inset-0 z-0 focus-visible:outline-none" />
      {row}
    </div>
  );
}

type CalendarProps = { marks: Record<string, CalendarMark | null>; onCalendar: (trip: ListTrip) => void };

function Group({ title, help, icon, count, right, trips, today, waiting, unsent, marks, onCalendar }: { title: string; help: string; icon: LucideIcon; count: number; right?: string; trips: ListTrip[]; today: string; waiting: Set<string>; unsent: Set<string> } & CalendarProps) {
  return (
    <SetupCard icon={icon} title={title} help={help} end={<HeaderChip>{right ?? `${count} trip${count === 1 ? "" : "s"}`}</HeaderChip>} bodyClassName="space-y-0 p-0">
      {trips.map((t) => (
        <TripRow key={t.id} trip={t} today={today} waiting={waiting.has(t.id)} unsent={unsent.has(t.id)} mark={marks[t.id] ?? null} onCalendar={onCalendar} />
      ))}
    </SetupCard>
  );
}

const NEW_TRIP_DEFAULTS = { destination: null, end_date: null, status: "active", total: 0, count: 0 };

export function TripsList({ trips: saved, today }: { trips: ListTrip[]; today: string }) {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const { items: pending } = useOutbox(userId);
  useEffect(() => { createClient().auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null)); }, []);
  useEffect(() => {
    const again = () => router.refresh();
    window.addEventListener(SYNCED_EVENT, again);
    return () => window.removeEventListener(SYNCED_EVENT, again);
  }, [router]);
  const trips = useMemo(
    () => applyRows(saved, pending, "trips").map((t) => ({ ...NEW_TRIP_DEFAULTS, ...t })),
    [saved, pending]
  );
  const waiting = useMemo(() => waitingRowIds(pending, "trips"), [pending]);
  const unsent = useMemo(() => new Set(pending.filter((i) => isRowSave(i) && i.table === "trips" && i.isNew).map((i) => i.id)), [pending]);
  const [tab, setTab] = useState<Tab>("active");
  const [query, setQuery] = useState("");

  // Which trips this device has sent to a calendar (kept on the phone; the app cannot look inside the calendar)
  const [marks, setMarks] = useState<Record<string, CalendarMark | null>>({});
  const tripIds = trips.map((t) => t.id).join(",");
  useEffect(() => {
    const load = () => setMarks(Object.fromEntries(tripIds.split(",").filter(Boolean).map((id) => [id, readMark(id)])));
    load();
    window.addEventListener(MARK_EVENT, load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener(MARK_EVENT, load);
      window.removeEventListener("storage", load);
    };
  }, [tripIds]);
  const [calendarTrip, setCalendarTrip] = useState<ListTrip | null>(null);
  const closeCalendar = useCallback(() => setCalendarTrip(null), []);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const filtered = useMemo(() => trips.filter((t) => matchesQuery(t, query)), [trips, query]);
  const active = useMemo(() => sortActive(filtered, today), [filtered, today]);
  const years = useMemo(() => groupCompletedByYear(filtered), [filtered]);
  const completedCount = years.reduce((n, y) => n + y.trips.length, 0);

  const allActive = trips.filter((t) => t.status !== "completed").length;
  const allCompleted = trips.length - allActive;
  const totalSpent = trips.reduce((s, t) => s + t.total, 0);

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "active", label: "Active", count: allActive },
    { id: "completed", label: "Completed", count: allCompleted },
    { id: "all", label: "All", count: trips.length },
  ];
  const tabIcon: Record<Tab, LucideIcon> = { active: Plane, completed: CheckSquare, all: Layers };

  const showActive = tab !== "completed";
  const showCompleted = tab !== "active";
  const nothing = (showActive ? active.length : 0) + (showCompleted ? completedCount : 0) === 0;

  return (
    <div className="mt-6 space-y-6">
      <OfflineNotice savedAt={null} writable />
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Active", value: String(allActive) },
          { label: "Completed", value: String(allCompleted) },
          { label: "Total spent", value: formatCurrency(totalSpent, "USD") },
        ].map((s) => (
          <Card key={s.label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{s.label}</p>
              <p className="mt-1 truncate text-lg font-bold sm:text-2xl">{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs label="Trip filter" value={tab} onChange={(id) => setTab(id as typeof tab)} options={tabs.map((t) => ({ id: t.id, label: t.label, count: t.count, icon: tabIcon[t.id] }))} />

        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or destination"
            aria-label="Search trips"
            className="h-10 w-full rounded-lg border bg-background pl-9 pr-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <Button type="button" variant="ghost" size="icon" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-0 top-1/2 h-9 w-9 -translate-y-1/2 text-muted-foreground md:h-9 md:w-9">
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {nothing && (
        <Card>
          <CardContent className="py-12 text-center">
            <Plane className="mx-auto mb-3 h-10 w-10 text-muted-foreground" aria-hidden="true" />
            <p className="text-muted-foreground">
              {query
                ? `No trips match “${query}”.`
                : tab === "completed"
                  ? "No completed trips yet. Mark a trip as completed once its receipts are in."
                  : "No active trips."}
            </p>
          </CardContent>
        </Card>
      )}

      {showActive && active.length > 0 && (
        <Group title="Active trips" help="Receipts can still be added" icon={Plane} count={active.length} trips={active} today={today} waiting={waiting} unsent={unsent} marks={marks} onCalendar={setCalendarTrip} />
      )}

      {showCompleted && years.length > 0 && (
        <div className="space-y-4">
          {years.map((y) => (
            <Group key={y.year} title={tab === "completed" ? y.year : `Completed trips · ${y.year}`} help={`${y.trips.length} trip${y.trips.length === 1 ? "" : "s"}, every invoice is in`} icon={CheckSquare} count={y.trips.length} right={formatCurrency(y.total, "USD")} trips={y.trips} today={today} waiting={waiting} unsent={unsent} marks={marks} onCalendar={setCalendarTrip} />
          ))}
        </div>
      )}

      {calendarTrip && <CalendarSheet trip={calendarTrip} mark={marks[calendarTrip.id] ?? null} onClose={closeCalendar} onAdded={setToast} />}

      {toast && (
        <div role="status" className="fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[70] mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-xl md:bottom-6">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500">
            <Check className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="text-sm font-semibold">{toast}</span>
        </div>
      )}
    </div>
  );
}
