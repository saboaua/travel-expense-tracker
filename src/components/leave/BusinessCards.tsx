"use client";

import Link from "next/link";
import { useState } from "react";
import { Briefcase, Building2, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SetupCard } from "@/components/ui/setup-card";
import { OrgLogo } from "@/components/leave/OrgLogo";
import { StartBusiness } from "@/components/leave/StartBusiness";
import { fmtDays } from "@/lib/leave/days";
import { ROLE_LABEL } from "@/lib/leave/permissions";
import { canStartBusiness } from "@/lib/leave/business-plans";
import { useMyBusinessPlan, useMyOrgs, type MyOrg } from "@/lib/leave/use-leave";
import { useSchedule } from "@/lib/schedule/use-schedule";
import { scheduleMix, weekStart } from "@/lib/schedule/shifts";
import { addDaysISO, todayISO } from "@/lib/utils";

/** One figure of the card: a small label, the value, and a line under it. */
function Metric({ label, short, value, text, tone, testId }: { label: string; short: string; value: React.ReactNode; text: string; tone?: "blue"; testId: string }) {
  return (
    <div className="min-w-0 px-3 py-3 first:pl-4 last:pr-4 sm:px-4" data-testid={testId}>
      <p className="truncate text-xs font-medium text-muted-foreground"><span className="sm:hidden">{short}</span><span className="hidden sm:inline">{label}</span></p>
      <p className={`mt-1 truncate text-[17px] font-bold leading-tight ${tone === "blue" ? "text-primary" : ""}`}>{value}</p>
      <p className="mt-0.5 truncate text-xs text-muted-foreground">{text}</p>
    </div>
  );
}

/** One business, as a single card that opens it. Leave balance, waiting requests and the kind of schedule sit under the name. */
function BusinessCard({ o, readOnly }: { o: MyOrg; readOnly: boolean }) {
  const base = `/business/leave/${o.org.id}`;
  const today = todayISO();
  const from = weekStart(today);
  const sched = useSchedule(o.org.id, from, addDaysISO(from, 6), false);
  const mix = scheduleMix(sched.shifts);
  const role = `${ROLE_LABEL[o.me.role]}${readOnly ? " · Read only" : ""}`;
  return (
    <Link href={base} data-testid="biz-card" aria-label={`Open ${o.org.name}`} className="group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <SetupCard
        icon={o.org.logo ? undefined : Building2}
        iconNode={o.org.logo ? <OrgLogo logo={o.org.logo} className="h-[30px] w-[30px] border-0 p-0.5" /> : undefined}
        title={o.org.name}
        help={<>{role} · <span className="sm:hidden">Time & schedule</span><span className="hidden sm:inline">Time off & schedule</span></>}
        end={<span className="inline-flex h-9 items-center gap-1 rounded-full border border-primary/30 bg-background px-4 text-sm font-semibold text-primary group-hover:bg-primary/5" data-testid="biz-open">Open<ChevronRight className="h-4 w-4" aria-hidden="true" /></span>}
        bodyClassName="p-0">
        <div className="grid grid-cols-3 divide-x">
          <Metric testId="biz-leave" label="Leave balance" short="Leave" value={o.left != null ? `${fmtDays(o.left)} ${o.left === 1 ? "day" : "days"}` : "—"} text="Vacation & sick" />
          <Metric testId="biz-requests" label="Requests" short="Requests" tone={o.waiting > 0 ? "blue" : undefined}
            value={o.waiting > 0 ? <><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-primary align-middle" aria-hidden="true" />{o.waiting} waiting</> : "None"}
            text={o.waiting > 0 ? "Needs review" : "All clear"} />
          <Metric testId="biz-schedule" label="Schedule" short="Schedule" value={sched.loading ? "…" : mix.title} text={sched.loading ? " " : mix.text} />
        </div>
      </SetupCard>
    </Link>
  );
}

/** Your businesses on the Business page: a card for each, or the way to start one. The free plan has one business; Business Pro adds more. */
export function BusinessCards() {
  const { loading, setup, orgs, reload } = useMyOrgs();
  const mine = useMyBusinessPlan();
  const [open, setOpen] = useState(false);
  const canStart = canStartBusiness({ cap: mine.plan.cap, owned: Math.max(mine.plan.owned, orgs.filter((o) => o.org.owner_id === o.me.user_id).length) });
  if (loading || setup) return null;
  return (
    <>
      {orgs.length === 0 ? (
        <EmptyState icon={Briefcase} tone="people" title="Start your business" testId="biz-empty"
          action={<Button type="button" className="h-11 gap-2" onClick={() => setOpen(true)} data-testid="leave-start"><Plus className="h-5 w-5" aria-hidden="true" />Start a business</Button>}>
          It holds your team&apos;s vacation and sick leave and the work schedule. Or sign in with the email you were invited on.
        </EmptyState>
      ) : orgs.map((o) => <BusinessCard key={o.org.id} o={o} readOnly={mine.plan.locked.includes(o.org.id)} />)}
      {orgs.length > 0 && (
        <Button type="button" variant="ghost" className="h-11 w-full gap-2 text-primary" onClick={() => setOpen(true)} data-testid="leave-start-another"><Plus className="h-4 w-4" aria-hidden="true" />{canStart ? "Start another business" : "Add another business"}</Button>
      )}
      {open && <StartBusiness canStart={canStart} onClose={() => setOpen(false)} onCreated={async () => { await Promise.all([reload(), mine.reload()]); }} />}
    </>
  );
}
