"use client";

import { useMemo, useState } from "react";
import { OrgLogo } from "@/components/leave/OrgLogo";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Back } from "@/components/personal/FixedCosts";
import { IconTile } from "@/components/ui/icon-tile";
import { PageHeader } from "@/components/ui/page-header";
import { initialsOf } from "@/lib/leave/card";
import { CalendarClock, CalendarRange, LayoutGrid, ListChecks, Settings, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { ModuleSwitcher, type Module } from "@/components/leave/ModuleSwitcher";
import { ApprovalsTab } from "@/components/leave/ApprovalsTab";
import { ManageTab } from "@/components/leave/ManageTab";
import { Msg } from "@/components/leave/parts";
import { OverviewTab } from "@/components/leave/OverviewTab";
import { TimeOffTab } from "@/components/leave/TimeOffTab";
import { JobsTab } from "@/components/jobs/JobsTab";
import { ScheduleTab } from "@/components/schedule/ScheduleTab";
import { canManageJobs } from "@/lib/jobs/jobs";
import { leaveMessage } from "@/lib/leave/errors";
import { ROLE_LABEL, can } from "@/lib/leave/permissions";
import { sectionsFor } from "@/lib/leave/sections";
import { useLeaveOrg, useMyBusinessPlan } from "@/lib/leave/use-leave";
import Link from "next/link";

/** One business: your days, the people, holidays and closed days, who is told, settings. The owner and HR see everything; others see their own part. */
export function LeaveOrgPage({ id, tab: startTab, from, prefill }: { id: string; /** Days to fill in on the Time off tab (from the holiday card's tip) */ prefill?: { from: string; to: string }; /** Which tab to open on (a card on the dashboard opens your time off, or the approvals waiting for you) */ tab?: string; /** Where you came from, so Back returns there */ from?: string }) {
  const s = useLeaveOrg(id);
  const plan = useMyBusinessPlan();
  const locked = plan.plan.locked.includes(id);
  const [tab, setTab] = useState(startTab ?? "overview");
  const staff = !!s.me && can(s.me, "manage_people");
  const manages = !!s.me && (sectionsFor(s.me.role, s.org?.hr_sections).length > 0 || can(s.me, "export")); // Manage also holds Export, for anyone who can export
  const asks = !!s.me && can(s.me, "request") && s.me.on_schedule;
  const answers = !!s.me && (can(s.me, "approve") || can(s.me, "confirm_sick") || s.me.role === "owner" || s.me.role === "hr"); // owner and HR always see Approvals: every request, answered or waiting
  const jobsOn = !!s.me && (canManageJobs(s.me.role) || !!s.org?.trade); // managers always, so they can set it up; everyone else once the business has chosen its kind of work
  const options = useMemo(() => [
    { id: "overview", label: "Overview", icon: LayoutGrid, iconTone: "travel" as const },
    ...(asks ? [{ id: "timeoff", label: "Time off", icon: CalendarClock, iconTone: "spend" as const }] : []),
    { id: "schedule", label: "Schedule", icon: CalendarRange, iconTone: "projects" as const },
    ...(jobsOn ? [{ id: "jobs", label: "Jobs", icon: Wrench, iconTone: "spend" as const }] : []),
    ...(answers ? [{ id: "approvals", label: "Approvals", icon: ListChecks, iconTone: "documents" as const, count: s.waiting + s.sickWaiting > 0 ? s.waiting + s.sickWaiting : undefined, badge: true }] : []),
    ...(manages ? [{ id: "manage", label: "Manage", icon: Settings, iconTone: "admin" as const }] : []),
  ], [asks, jobsOn, answers, manages, s.waiting, s.sickWaiting]);
  const STATUS: Record<string, string> = { overview: "Your days and what is waiting", timeoff: "Ask for days off", schedule: "Shifts and who is working", jobs: "Clients, bookings and invoices", manage: "People, holidays and settings" };
  const modules: Module[] = options.map((o) => ({ id: o.id, label: o.label, icon: o.icon, iconTone: o.iconTone, count: "count" in o ? o.count : undefined, status: o.id === "approvals" ? ("count" in o && o.count ? `${o.count} waiting for review` : "Nothing waiting for review") : STATUS[o.id] ?? "" }));
  const active = options.some((o) => o.id === tab) ? tab : "overview";

  return (
    <div className={`${PAGE_WIDTH.formColumnSide} space-y-3 p-4 pb-28 md:p-8`}>
      {from === "home" ? <Back href="/" text="Home" /> : <Back href="/business" text="Business" />}
      {s.loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : s.setup ? <Msg error={leaveMessage("setup")} testId="leave-setup" /> : s.missing || !s.org || !s.me ? (
        <p className="rounded-2xl border bg-card p-4 text-sm" data-testid="leave-missing">You are not part of this business. If you were invited, sign in with the email address the invite was sent to.</p>
      ) : (
        <>
          <PageHeader plain title={s.org.name} description={`${ROLE_LABEL[s.me.role]}${staff ? ` · ${s.used} of ${s.limit} places used` : ""}`}
            icon={s.org.logo ? <OrgLogo logo={s.org.logo} className="h-11 w-11" /> : <IconTile tone="people" className="h-11 w-11"><span className="text-[15px] font-extrabold">{initialsOf(s.org.name)}</span></IconTile>}
            actions={asks && !locked && active !== "timeoff" ? <>
              <Button className="hidden h-11 shrink-0 sm:inline-flex" onClick={() => setTab("timeoff")} data-testid="ov-ask">Ask for time off</Button>
              <Button block className="h-12 sm:hidden" onClick={() => setTab("timeoff")} data-testid="ov-ask-mobile">Ask for time off</Button>
            </> : undefined} />
          {locked && (
            <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-50" data-testid="leave-locked">
              <p className="font-semibold">This business is read only</p>
              <p>{leaveMessage("plan_ended")} Your first business keeps working on the free plan.</p>
              <Link href="/business/leave/plans" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 font-bold text-primary-foreground" data-testid="leave-locked-renew">Renew Business Pro</Link>
            </div>
          )}
          <ModuleSwitcher modules={modules} value={active} onChange={setTab} businessName={s.org.name} />
          <div className="hidden md:block"><Tabs options={options} value={active} onChange={setTab} label="Business sections" size="lg" className="md:!max-w-none" /></div>
          <div role="tabpanel" className={active === "overview" || active === "timeoff" || active === "schedule" || active === "jobs" || active === "manage" ? "md:!max-w-none" : undefined} data-testid="leave-panel" aria-label={options.find((o) => o.id === active)?.label as string}>
            {active === "overview" && <OverviewTab s={s} go={setTab} />}
            {active === "timeoff" && asks && <TimeOffTab s={s} prefill={prefill} />}
            {active === "schedule" && <ScheduleTab s={s} />}
            {active === "jobs" && <JobsTab s={s} goManage={() => setTab("manage")} />}
            {active === "approvals" && answers && <ApprovalsTab s={s} />}
            {active === "manage" && manages && <ManageTab s={s} />}
          </div>
        </>
      )}
    </div>
  );
}
