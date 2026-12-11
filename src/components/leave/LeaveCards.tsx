"use client";

import Link from "next/link";
import { Briefcase, Building2, ChevronRight, Clock, History, Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { SetupCard } from "@/components/ui/setup-card";
import { useAccess } from "@/lib/use-access";
import { fmtDays } from "@/lib/leave/days";
import { ROLE_LABEL } from "@/lib/leave/permissions";
import { ScheduleStrip, ScheduleTile, useMySchedule } from "@/components/schedule/MySchedule";
import { OrgLogo } from "@/components/leave/OrgLogo";
import { firstNameOf, initialsOf, nextOffText, partWord, usedShare } from "@/lib/leave/card";
import { shortDate } from "@/lib/holidays/format";
import { useMyOrgs, type MyOrg } from "@/lib/leave/use-leave";
import { cn, todayISO } from "@/lib/utils";

/**
 * On Home: a banner above everything for each business with requests waiting for your answer, then a card for each business
 * you belong to (or one way in when you belong to none). `beside` sits in the same grid, so on a wide screen it is next to the
 * leave card. Shown only to roles that have the option; without it `beside` stands alone.
 */
export function LeaveCards({ beside }: { /** Another Home card to show next to the leave cards */ beside?: React.ReactNode }) {
  const { perms, role } = useAccess();
  if (role !== "admin" && !perms.has("leave")) return <>{beside}</>;
  return <Cards beside={beside} />;
}

const GRID = "grid gap-4 lg:grid-cols-2 lg:items-stretch";

function Cards({ beside }: { beside?: React.ReactNode }) {
  const { loading, setup, orgs } = useMyOrgs();
  if (loading || setup) return <>{beside}</>;
  if (orgs.length === 0) {
    return (
      <div className={GRID}>
      <Link href="/business/leave" className="flex min-h-16 items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/50" data-testid="leave-card-start">
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Briefcase className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1"><b className="block text-[15px]">Vacation & sick leave</b><span className="block text-sm text-muted-foreground">Start a business or join one you were invited to</span></span>
        <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      </Link>
      {beside}
      </div>
    );
  }
  return (
    <>
      {orgs.filter((o) => o.waiting > 0).map((o) => <WaitingBanner key={o.org.id} o={o} />)}
      <div className={GRID}>
        {orgs.map((o) => <OrgCard key={o.org.id} o={o} />)}
        {beside}
      </div>
    </>
  );
}

/** Above the cards: requests waiting for your answer, with one button to the approvals. */
function WaitingBanner({ o: { org, waiting } }: { o: MyOrg }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="leave-card-waiting">
      <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm"><b>{waiting} {waiting === 1 ? "request is" : "requests are"} waiting for your answer</b> <span className="text-xs opacity-80">· {org.name} Time Off approval</span></p>
      <Link href={`/business/leave/${org.id}?from=home&tab=approvals`} className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="leave-card-review">Review request</Link>
    </div>
  );
}

/** One business on Home: your balance for the year, what you have booked, and the way to ask for more. */
function OrgCard({ o }: { o: MyOrg }) {
  const { org, me, left, used, total, next, pending } = o;
  const sched = useMySchedule(o);
  const today = todayISO();
  const first = firstNameOf(me);
  const year = today.slice(0, 4);
  const base = `/business/leave/${org.id}?from=home`;
  const active = !!next && next.from <= today && next.to >= today;
  const oneDay = !!next && next.from === next.to;
  const sub = !next ? "" : oneDay ? [partWord(next.from_part === "full" ? next.to_part : next.from_part), `${fmtDays(next.days)} ${next.days === 1 ? "day" : "days"}`].filter(Boolean).join(" · ") : nextOffText(next);
  const schedHref = `${base}&tab=schedule`;
  const usedPct = used != null && total ? usedShare(used, total) : 0;
  const waitPct = pending > 0 && total ? Math.min(100 - usedPct, usedShare(pending, total)) : 0;
  return (
    <SetupCard
      icon={org.logo ? undefined : Building2}
      iconNode={org.logo ? <OrgLogo logo={org.logo} className="h-[30px] w-[30px] border-0 p-0.5" /> : undefined}
      title={sched.show ? <>Time Off & Schedule<span className="hidden sm:inline"> {"\u00b7"} {org.name}</span></> : `My Time Off \u00b7 ${org.name}`}
      help={<span data-testid="leave-card-sub">{sched.show && <span className="sm:hidden">{org.name} {"\u00b7"} </span>}{[first, ROLE_LABEL[me.role], year].filter(Boolean).join(" \u00b7 ")}</span>}
      end={<Link href={`${base}&tab=overview`} aria-label={`${org.name}, vacation and sick leave`} className="flex items-center gap-2 rounded-lg after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="leave-card">
        {left != null && <span className="text-right"><b className="block text-xl leading-none tabular-nums text-primary" data-testid="leave-card-left">{fmtDays(left)}</b><span className="text-xs text-muted-foreground">days left</span></span>}
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>}
      className="relative h-full"
      bodyClassName="flex flex-1 flex-col space-y-0 p-4"
    >
      {used != null && total != null && total > 0 && (
        <div data-testid="leave-card-bar">
          <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${fmtDays(used)} used and ${fmtDays(pending)} waiting, of ${fmtDays(total)} days`}>
            <div className="h-full bg-primary" style={{ width: `${usedPct}%` }} />
            <div className="h-full bg-sky-400" style={{ width: `${waitPct}%` }} />
          </div>
          <p className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 text-xs text-muted-foreground">
            <span className="flex gap-3"><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" /><b className="text-foreground">{fmtDays(used)}</b> used</span>{pending > 0 && <span className="inline-flex items-center gap-1.5" data-testid="leave-card-waiting-days"><i className="h-2 w-2 rounded-full bg-sky-400" aria-hidden="true" /><b className="text-foreground">{fmtDays(pending)}</b> waiting</span>}</span>
            <span>of {fmtDays(total)} days</span>
          </p>
        </div>
      )}
      {(left != null || sched.show) && (
        <div className={cn("mt-4 grid gap-2 border-t pt-4", left != null && sched.show && "sm:grid-cols-2")}>
          {left != null && (
            <div className={cn("flex min-w-0 items-center gap-3", sched.show && "rounded-xl border bg-muted/30 px-3 py-2.5")} data-testid="leave-card-next">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary" aria-hidden="true">{initialsOf(first || me.email)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{next ? `${active ? "Away today" : "Next time off"} \u2014 ${shortDate(active ? today : next.from)}` : "No time off booked"}</span>
                <span className="block truncate text-xs text-muted-foreground">{next ? sub : "Ask for some days when you need them"}</span>
              </span>
              {next && <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${active ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200" : "bg-muted text-muted-foreground"}`}>{active ? "Active" : "Upcoming"}</span>}
            </div>
          )}
          {sched.show && <ScheduleTile s={sched} href={schedHref} />}
        </div>
      )}
      {sched.show && <ScheduleStrip s={sched} />}
      <div className="min-h-4 flex-1" />
      <div className="relative z-10 mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3">
        <Link href={`${base}&tab=overview&history=1`} className="order-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:order-1 sm:mr-auto" data-testid="leave-card-history"><History className="h-4 w-4" aria-hidden="true" />See history</Link>
        {sched.show && (
          <Link href={schedHref} className={buttonVariants({ variant: "outline", size: "sm", className: "order-3 ml-auto h-11 max-sm:h-auto max-sm:min-h-11 max-sm:border-0 max-sm:bg-transparent max-sm:px-1 max-sm:text-primary max-sm:shadow-none sm:order-2 sm:ml-0" })} data-testid="sched-card-open">{sched.empty ? "Open schedule" : sched.manager ? "Edit schedule" : "Open schedule"}</Link>
        )}
        <Link href={`${base}&tab=timeoff`} className={buttonVariants({ size: "sm", className: "order-1 h-11 w-full gap-1.5 sm:order-3 sm:w-auto" })} data-testid="leave-card-request"><Plus className="h-4 w-4" aria-hidden="true" />Request time off</Link>
      </div>
    </SetupCard>
  );
}
