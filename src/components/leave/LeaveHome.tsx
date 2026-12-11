"use client";

import Link from "next/link";
import { useState } from "react";
import { Briefcase, ChevronRight, Crown, Plus } from "lucide-react";
import { StartBusiness } from "@/components/leave/StartBusiness";
import { OrgLogo } from "@/components/leave/OrgLogo";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Back, Title } from "@/components/personal/FixedCosts";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Chip, Msg } from "@/components/leave/parts";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { ROLE_LABEL } from "@/lib/leave/permissions";
import { leaveMessage } from "@/lib/leave/errors";
import { useMyBusinessPlan, useMyOrgs } from "@/lib/leave/use-leave";
import { canStartBusiness } from "@/lib/leave/business-plans";
import { formatDate } from "@/lib/utils";
import { fmtDays } from "@/lib/leave/days";

/** The businesses you belong to for vacation and sick leave, and a way to start your own. */
export function LeaveHome() {
  const { loading, setup, orgs, reload } = useMyOrgs();
  const mine = useMyBusinessPlan();
  const canStart = canStartBusiness({ cap: mine.plan.cap, owned: Math.max(mine.plan.owned, orgs.filter((o) => o.org.owner_id === o.me.user_id).length) });
  const [open, setOpen] = useState(false);

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-4 p-4 pb-28 md:p-8`}>
      <Back href="/business" text="Business" />
      <Title title="Your businesses" sub="Each business has its vacation and sick leave and its work schedule" icon={Briefcase} tone="people" chips={!loading && !setup ? <Button type="button" className="h-11 max-sm:w-full" onClick={() => setOpen(true)} data-testid="leave-start"><Plus className="h-5 w-5" aria-hidden="true" />Start a business</Button> : undefined} />
      {setup && <Msg error={leaveMessage("setup")} testId="leave-setup" />}
      {loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : !setup && (
        <>
          {!mine.loading && (mine.plan.running || mine.plan.locked.length > 0) && (
            <div className="flex items-center gap-3 rounded-2xl border bg-card p-4" data-testid="leave-plan">
              <Crown className="h-6 w-6 shrink-0 text-yellow-600" aria-hidden="true" />
              <div className="min-w-0 flex-1 text-sm">
                {mine.plan.running
                  ? <><b className="block">Business Pro: {mine.plan.plan_name}</b><span className="text-muted-foreground">{mine.plan.owned} of {mine.plan.cap} businesses{mine.plan.ends_on ? `, until ${formatDate(mine.plan.ends_on)}` : ""}</span></>
                  : <><b className="block">Your Business Pro plan ended</b><span className="text-muted-foreground">{mine.plan.locked.length} business{mine.plan.locked.length === 1 ? " is" : "es are"} read only until you renew.</span></>}
              </div>
              <Link href="/business/leave/plans" className="inline-flex min-h-11 items-center rounded-lg border border-input bg-background px-4 text-sm font-semibold hover:bg-accent" data-testid="leave-plan-link">{mine.plan.running ? "Manage" : "Renew"}</Link>
            </div>
          )}
          {orgs.length === 0 ? (
            <EmptyState icon={Briefcase} tone="projects" title="No business yet" testId="leave-empty">Start one with Start a business above, or sign in with the email address you were invited on.</EmptyState>
          ) : (
            <SetupCard icon={Briefcase} title="Your businesses" help="Tap one to open it" end={<HeaderChip>{orgs.length}</HeaderChip>} bodyClassName="space-y-0 p-0">
            <ul className="divide-y" data-testid="leave-orgs">
              {orgs.map(({ org, me, left }) => (
                <li key={org.id}>
                  <Link href={`/business/leave/${org.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/40" data-testid="leave-org-link">
                    <OrgLogo logo={org.logo} />
                    <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{org.name}</b><span className="mt-0.5 block text-[13px] text-muted-foreground">{ROLE_LABEL[me.role]}{left != null && ` · ${fmtDays(left)} days left`}</span></span>
                    {mine.plan.locked.includes(org.id) && <Chip tone="warn">Read only</Chip>}
                    <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
            </SetupCard>
          )}
          {open && <StartBusiness canStart={canStart} onClose={() => setOpen(false)} onCreated={async () => { await Promise.all([reload(), mine.reload()]); }} />}
        </>
      )}
    </div>
  );
}
