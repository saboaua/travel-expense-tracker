"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Briefcase, CalendarDays, ChevronRight, Clock, Users } from "lucide-react";
import { useAccess } from "@/lib/use-access";
import { fmtDays } from "@/lib/leave/days";
import { ROLE_LABEL } from "@/lib/leave/permissions";
import { OrgLogo } from "@/components/leave/OrgLogo";
import { awayText, firstNameOf, initialsOf, nextOffText, usedShare } from "@/lib/leave/card";
import { useTeam } from "@/lib/leave/use-team";
import { useMyOrgs, type MyOrg } from "@/lib/leave/use-leave";
import { todayISO } from "@/lib/utils";

/** A card on Home for each business you belong to, and one way in when you belong to none. Shown only to roles that have the option. */
export function LeaveCards() {
  const { perms, role } = useAccess();
  if (role !== "admin" && !perms.has("leave")) return null;
  return <Cards />;
}

function Cards() {
  const { loading, setup, orgs } = useMyOrgs();
  if (loading || setup) return null;
  if (orgs.length === 0) {
    return (
      <Link href="/business/leave" className="flex min-h-16 items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/50" data-testid="leave-card-start">
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Briefcase className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1"><b className="block text-[15px]">Vacation & sick leave</b><span className="block text-sm text-muted-foreground">Start a business or join one you were invited to</span></span>
        <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      </Link>
    );
  }
  return <>{orgs.map((o) => <OrgCard key={o.org.id} o={o} />)}</>;
}

/** One business on Home: its balance for the year, who is away today, and your next time off. */
function OrgCard({ o: { org, me, left, used, total, next, waiting } }: { o: MyOrg }) {
  const today = todayISO();
  const team = useTeam(org.id, today, today);
  const away = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of team.rows) if (r.status === "approved" && r.from_date <= today && r.to_date >= today) seen.set(r.member_id, r.who);
    return [...seen.values()];
  }, [team.rows, today]);
  const first = firstNameOf(me);
  const year = today.slice(0, 4);
  return (
    <Link href={`/business/leave/${org.id}?from=home&tab=${waiting > 0 ? "approvals" : "timeoff"}`} className="block rounded-2xl border bg-card p-4 transition-colors hover:border-primary/50" data-testid="leave-card" aria-label={`${org.name}, vacation and sick leave`}>
      <div className="flex items-center gap-3">
        <OrgLogo logo={org.logo} />
        <span className="min-w-0 flex-1"><b className="block truncate text-base">{org.name}</b><span className="block truncate text-xs text-muted-foreground" data-testid="leave-card-sub">{[first, ROLE_LABEL[me.role], year].filter(Boolean).join(" · ")}</span></span>
        {left != null && <span className="text-right"><b className="block text-2xl leading-none tabular-nums" data-testid="leave-card-left">{fmtDays(left)}</b><span className="text-xs text-muted-foreground">days left</span></span>}
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </div>
      {used != null && total != null && total > 0 && (
        <div className="mt-3" data-testid="leave-card-bar">
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${fmtDays(used)} of ${fmtDays(total)} days used`}><div className="h-full rounded-full bg-primary" style={{ width: `${usedShare(used, total)}%` }} /></div>
          <p className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{fmtDays(used)} {used === 1 ? "day" : "days"} used</span><span>of {fmtDays(total)}</span></p>
        </div>
      )}
      {waiting > 0 && <p className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="leave-card-waiting"><Clock className="h-4 w-4 shrink-0" aria-hidden="true" />{waiting} {waiting === 1 ? "request is" : "requests are"} waiting for your answer</p>}
      <div className="mt-3 flex items-center gap-2.5 border-t pt-3" data-testid="leave-card-away">
        {away.length > 0 ? (
          <span className="flex shrink-0">{away.slice(0, 3).map((n, i) => <span key={n} className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-primary/15 text-[11px] font-semibold text-primary ${i ? "-ml-2" : ""}`} aria-hidden="true">{initialsOf(n)}</span>)}</span>
        ) : <Users className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />}
        <span className={`min-w-0 flex-1 text-sm ${away.length ? "" : "text-muted-foreground"}`}>{awayText(away)}</span>
      </div>
      {left != null && (
        <div className="mt-2.5 flex items-center gap-2.5 border-t pt-2.5" data-testid="leave-card-next">
          <CalendarDays className={`h-[18px] w-[18px] shrink-0 ${next ? "text-muted-foreground" : "text-primary"}`} aria-hidden="true" />
          <span className={`min-w-0 flex-1 text-sm ${next ? "" : "text-primary"}`}>{next ? `Your next time off: ${nextOffText(next)}` : "Request time off"}</span>
        </div>
      )}
    </Link>
  );
}
