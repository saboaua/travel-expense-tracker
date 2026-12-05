"use client";

import Link from "next/link";
import { Briefcase, ChevronRight } from "lucide-react";
import { useAccess } from "@/lib/use-access";
import { fmtDays } from "@/lib/leave/days";
import { ROLE_LABEL } from "@/lib/leave/permissions";
import { useMyOrgs } from "@/lib/leave/use-leave";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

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
  return (
    <>
      {orgs.map(({ org, me, left, waiting }) => (
        <Link key={org.id} href={`/business/leave/${org.id}`} className="flex min-h-16 items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/50" data-testid="leave-card" aria-label={`${org.name}, vacation and sick leave`}>
          <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground">{initials(org.name)}</span>
          <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{org.name}</b><span className="block text-sm text-muted-foreground">{ROLE_LABEL[me.role]} · Vacation & sick leave</span></span>
          {waiting > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="leave-card-waiting">{waiting} waiting</span>}
          {left != null && <span className="text-right"><b className="block text-xl leading-none tabular-nums" data-testid="leave-card-left">{fmtDays(left)}</b><span className="text-xs text-muted-foreground">days left</span></span>}
          <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        </Link>
      ))}
    </>
  );
}
