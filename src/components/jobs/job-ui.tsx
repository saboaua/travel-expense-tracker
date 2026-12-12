"use client";

import { MapPin, Navigation, Phone, UserRound } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { STATUS_LABEL, mapsLink, telLink, type Job, type JobStatus } from "@/lib/jobs/jobs";
import { typeOf, type JobTone } from "@/lib/jobs/trades";
import { hhmm } from "@/lib/schedule/shifts";
import { cn } from "@/lib/utils";

export const TONE: Record<JobTone, string> = {
  blue: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-100",
  orange: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-100",
  violet: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-100",
  red: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-100",
  green: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
};
const STATUS_TONE: Record<JobStatus, string> = {
  requested: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
  scheduled: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100",
  done: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  cancelled: "bg-muted text-muted-foreground",
};
export const Pill = ({ className, children }: { className: string; children: React.ReactNode }) => <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", className)}>{children}</span>;
export const StatusPill = ({ status, label }: { status: JobStatus; label?: string }) => <Pill className={STATUS_TONE[status]}>{label ?? STATUS_LABEL[status]}</Pill>;

/** A job in the list. Managers tap it to change it. */
export function JobCard({ j, trade, onOpen }: { j: Job; trade: string | null | undefined; onOpen?: () => void }) {
  const t = typeOf(trade, j.kind);
  const where = j.address || j.client_address;
  const body = (
    <>
      <span className="w-14 shrink-0 text-left text-sm font-bold tabular-nums leading-tight">{hhmm(j.start_time)}<span className="block text-xs font-normal text-muted-foreground">{hhmm(j.end_time)}</span></span>
      <span className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-2"><b className="min-w-0 truncate text-[15px]">{j.client_name}</b><Pill className={TONE[t.tone]}>{t.label}</Pill></span>
        {where && <span className="mt-0.5 flex items-center gap-1 text-[13px] text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{where}</span></span>}
        <span className="mt-1 flex items-center gap-1.5 text-[13px]">
          <UserRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          {j.who ? <span className="truncate">{j.who}</span> : <span className="font-semibold text-amber-700 dark:text-amber-300">Not assigned yet</span>}
          {j.status !== "scheduled" && <span className="ml-auto"><StatusPill status={j.status} /></span>}
        </span>
      </span>
    </>
  );
  const cls = cn("flex w-full min-w-0 items-start gap-3 rounded-xl border bg-card px-3 py-2.5", j.status === "cancelled" && "opacity-60");
  return onOpen
    ? <Button type="button" variant="ghost" onClick={onOpen} className={cn(cls, "h-auto justify-start whitespace-normal font-normal hover:bg-accent/40 md:h-auto")} data-testid="job-card">{body}</Button>
    : <div className={cls} data-testid="job-card">{body}</div>;
}

/** Directions in Google Maps and a call to the client: what the person on the road needs from a job. Shows only what the job has. */
export function GoButtons({ address, phone, name }: { address: string | null | undefined; phone: string | null | undefined; name: string }) {
  const map = mapsLink(address), tel = telLink(phone);
  if (!map && !tel) return null;
  return (
    <div className="flex flex-wrap gap-2 pt-1" data-testid="job-go">
      {map && <a href={map} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", className: "h-11 gap-2" })} data-testid="job-directions"><Navigation className="h-4 w-4" aria-hidden="true" />Directions</a>}
      {tel && <a href={tel} className={buttonVariants({ variant: "outline", className: "h-11 gap-2" })} data-testid="job-call"><Phone className="h-4 w-4" aria-hidden="true" />Call {name.split(" ")[0]}</a>}
    </div>
  );
}
