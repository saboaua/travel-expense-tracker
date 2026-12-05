"use client";

import { useMemo, useState } from "react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Back, Title } from "@/components/personal/FixedCosts";
import { Tabs } from "@/components/ui/tabs";
import { ApprovalsTab } from "@/components/leave/ApprovalsTab";
import { ManageTab } from "@/components/leave/ManageTab";
import { Msg } from "@/components/leave/parts";
import { OverviewTab } from "@/components/leave/OverviewTab";
import { TeamCalendar } from "@/components/leave/TeamCalendar";
import { TimeOffTab } from "@/components/leave/TimeOffTab";
import { leaveMessage } from "@/lib/leave/errors";
import { ROLE_LABEL, can } from "@/lib/leave/permissions";
import { useLeaveOrg } from "@/lib/leave/use-leave";

/** One business: your days, the people, holidays and closed days, who is told, settings. The owner and HR see everything; others see their own part. */
export function LeaveOrgPage({ id }: { id: string }) {
  const s = useLeaveOrg(id);
  const [tab, setTab] = useState("overview");
  const staff = !!s.me && can(s.me, "manage_people");
  const asks = !!s.me && can(s.me, "request") && s.me.on_schedule;
  const answers = !!s.me && (can(s.me, "approve") || can(s.me, "confirm_sick"));
  const options = useMemo(() => [
    { id: "overview", label: "Overview" },
    ...(asks ? [{ id: "timeoff", label: "Time off" }] : []),
    ...(answers ? [{ id: "approvals", label: "Approvals", count: s.waiting + s.sickWaiting > 0 ? s.waiting + s.sickWaiting : undefined }] : []),
    { id: "calendar", label: "Calendar" },
    ...(staff ? [{ id: "manage", label: "Manage" }] : []),
  ], [asks, answers, staff, s.waiting, s.sickWaiting]);
  const active = options.some((o) => o.id === tab) ? tab : "overview";

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-3 p-4 pb-28 md:p-8`}>
      <Back href="/business/leave" text="Vacation & sick leave" />
      {s.loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : s.setup ? <Msg error={leaveMessage("setup")} testId="leave-setup" /> : s.missing || !s.org || !s.me ? (
        <p className="rounded-2xl border bg-card p-4 text-sm" data-testid="leave-missing">You are not part of this business. If you were invited, sign in with the email address the invite was sent to.</p>
      ) : (
        <>
          <Title title={s.org.name} sub={`${ROLE_LABEL[s.me.role]}${staff ? ` · ${s.used} of ${s.limit} places used` : ""}`} />
          <Tabs options={options} value={active} onChange={setTab} label="Business sections" fullWidth />
          <div role="tabpanel" aria-label={options.find((o) => o.id === active)?.label as string}>
            {active === "overview" && <OverviewTab s={s} go={setTab} />}
            {active === "timeoff" && asks && <TimeOffTab s={s} />}
            {active === "approvals" && answers && <ApprovalsTab s={s} />}
            {active === "calendar" && <TeamCalendar s={s} />}
            {active === "manage" && staff && <ManageTab s={s} />}
          </div>
        </>
      )}
    </div>
  );
}
