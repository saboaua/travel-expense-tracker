"use client";

import Link from "next/link";
import { Briefcase, CalendarDays, CalendarRange, ChevronRight, FileText, FolderKanban, Plane, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { BusinessTabs } from "@/components/layout/BusinessTabs";
import { Title } from "@/components/personal/FixedCosts";
import { PageShell } from "@/components/layout/PageShell";
import { EmptyState } from "@/components/ui/empty-state";
import { IconTile } from "@/components/ui/icon-tile";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import type { IconTone } from "@/lib/icon-tones";
import { useAccess } from "@/lib/use-access";
import { useMyOrgs } from "@/lib/leave/use-leave";

type Row = { href: string; title: string; text: string; icon: typeof Plane; tone: IconTone; right?: string; testId: string };

/** The Business page, like the Personal page: everything business in one place. Trips, projects and reports, and vacation & sick leave, where a business is created or joined. */
export default function BusinessHubPage() {
  const { perms, role, loaded } = useAccess("/business");
  const leaveOn = role === "admin" || perms.has("leave");
  const leave = useMyOrgs();
  const waiting = leave.orgs.reduce((n, o) => n + o.waiting, 0);
  const work: Row[] = [
    ...(perms.has("trips") ? [{ href: "/trips", title: "Trips", text: "Plan business trips and track their expenses", icon: Plane, tone: "travel" as const, testId: "biz-trips" }] : []),
    ...(perms.has("trips") ? [{ href: "/projects", title: "Projects", text: "Group trips and costs by project", icon: FolderKanban, tone: "projects" as const, testId: "biz-projects" }] : []),
    ...(perms.has("reports") ? [{ href: "/reports", title: "Reports", text: "Spending reports and exports", icon: FileText, tone: "reports" as const, testId: "biz-reports" }] : []),
  ];
  // One business opens straight into it; with several, the list lets you choose
  const oneOrg = leave.orgs.length === 1 ? leave.orgs[0].org.id : null;
  const team: Row[] = leaveOn ? [{
    href: "/business/leave", title: "Vacation & sick leave", icon: CalendarDays, tone: "people", testId: "biz-leave",
    text: leave.loading ? " " : leave.orgs.length === 0 ? "Start a business or join one you were invited to" : leave.orgs.length === 1 ? leave.orgs[0].org.name : `${leave.orgs.length} businesses`,
    right: waiting > 0 ? `${waiting} waiting` : undefined,
  }, ...(leave.orgs.length > 0 ? [{
    href: oneOrg ? `/business/leave/${oneOrg}?tab=schedule` : "/business/leave", title: "Schedule", icon: CalendarRange, tone: "projects" as const, testId: "biz-schedule",
    text: "Who works when: office, remote and job sites",
  }] : [])] : [];

  const group = (name: string, help: string, icon: LucideIcon, rows: Row[], id: string) => rows.length === 0 ? null : (
    <SetupCard icon={icon} title={name} help={help} end={<HeaderChip>{rows.length}</HeaderChip>} bodyClassName="space-y-0 p-0" data-testid={id}>
      <ul className="divide-y">
        {rows.map((t) => (
          <li key={t.href}>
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

  return (
    <PageShell size="wide">
      <Title title="Business" sub="Trips, projects, reports and your team's vacation and sick leave." icon={Briefcase} tone="travel" />
      <BusinessTabs title="Business" />
      {loaded && work.length + team.length === 0 ? <EmptyState icon={FolderKanban} tone="projects" title="Nothing here yet">Your role has no business tools. Ask an admin to give you access.</EmptyState> : (
        <div className="grid items-start gap-4 lg:grid-cols-2"><div className="space-y-4">{group("Work", "Trips, projects and reports", Plane, work, "biz-work")}</div><div className="space-y-4">{group("Team", "Your people, their time away and who works when", Users, team, "biz-team")}</div></div>
      )}
    </PageShell>
  );
}
