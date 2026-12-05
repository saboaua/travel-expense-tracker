"use client";

import { useMemo, useState } from "react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Back, Title } from "@/components/personal/FixedCosts";
import { Tabs } from "@/components/ui/tabs";
import { CalendarTab } from "@/components/leave/CalendarTab";
import { Msg } from "@/components/leave/parts";
import { NoticesTab } from "@/components/leave/NoticesTab";
import { OverviewTab } from "@/components/leave/OverviewTab";
import { PeopleTab } from "@/components/leave/PeopleTab";
import { SettingsTab } from "@/components/leave/SettingsTab";
import { leaveMessage } from "@/lib/leave/errors";
import { ROLE_LABEL, can } from "@/lib/leave/permissions";
import { useLeaveOrg } from "@/lib/leave/use-leave";

/** One business: your days, the people, holidays and closed days, who is told, settings. The owner and HR see everything; others see their own part. */
export function LeaveOrgPage({ id }: { id: string }) {
  const s = useLeaveOrg(id);
  const [tab, setTab] = useState("overview");
  const staff = !!s.me && can(s.me, "manage_people");
  const options = useMemo(() => [
    { id: "overview", label: "Overview" },
    ...(staff ? [{ id: "people", label: "People" }] : []),
    { id: "calendar", label: "Holidays" },
    ...(staff ? [{ id: "notices", label: "Notices" }, { id: "settings", label: "Settings" }] : []),
  ], [staff]);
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
            {active === "overview" && <OverviewTab s={s} />}
            {active === "people" && staff && <PeopleTab s={s} />}
            {active === "calendar" && <CalendarTab s={s} />}
            {active === "notices" && staff && <NoticesTab s={s} />}
            {active === "settings" && staff && <SettingsTab s={s} />}
          </div>
        </>
      )}
    </div>
  );
}
