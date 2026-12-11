"use client";

import Link from "next/link";
import { useState } from "react";
import { Briefcase, Building2, CalendarDays, CalendarRange, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconTile } from "@/components/ui/icon-tile";
import { SetupCard } from "@/components/ui/setup-card";
import { OrgLogo } from "@/components/leave/OrgLogo";
import { StartBusiness } from "@/components/leave/StartBusiness";
import { fmtDays } from "@/lib/leave/days";
import { ROLE_LABEL } from "@/lib/leave/permissions";
import { canStartBusiness } from "@/lib/leave/business-plans";
import { useMyBusinessPlan, useMyOrgs, type MyOrg } from "@/lib/leave/use-leave";
import type { IconTone } from "@/lib/icon-tones";

type Part = { href: string; title: string; text: string; right?: string; icon: typeof CalendarDays; tone: IconTone; testId: string };

/** One business and what it holds. The business is the card; vacation and sick leave and the schedule are its parts, and each opens straight into it. */
function BusinessCard({ o, readOnly }: { o: MyOrg; readOnly: boolean }) {
  const base = `/business/leave/${o.org.id}`;
  const parts: Part[] = [
    { href: `${base}?tab=overview`, title: "Vacation & sick leave", icon: CalendarDays, tone: "people", testId: "biz-leave",
      text: o.left != null ? `${fmtDays(o.left)} ${o.left === 1 ? "day" : "days"} left` : "Time off, balances and who is away", right: o.waiting > 0 ? `${o.waiting} waiting` : undefined },
    { href: `${base}?tab=schedule`, title: "Schedule", icon: CalendarRange, tone: "projects", testId: "biz-schedule", text: "Shifts at the office, remote and on site" },
  ];
  return (
    <SetupCard
      icon={o.org.logo ? undefined : Building2}
      iconNode={o.org.logo ? <OrgLogo logo={o.org.logo} className="h-[30px] w-[30px] border-0 p-0.5" /> : undefined}
      title={o.org.name} help={`${ROLE_LABEL[o.me.role]}${readOnly ? " · Read only" : ""}`} bodyClassName="space-y-0 p-0" data-testid="biz-card">
      <ul className="divide-y">
        {parts.map((t) => (
          <li key={t.testId}>
            <Link href={t.href} data-testid={t.testId} className="group flex min-h-[64px] min-w-0 items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
              <IconTile tone={t.tone} className="h-11 w-11"><t.icon className="h-[22px] w-[22px]" /></IconTile>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold leading-snug">{t.title}</span>
                <span className="block text-[13px] text-muted-foreground">{t.text}{t.right ? <> {"·"} <span className="font-semibold text-primary">{t.right}</span></> : null}</span>
              </span>
              <ChevronRight className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </SetupCard>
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
