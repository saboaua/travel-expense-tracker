"use client";

import Link from "next/link";
import { useState } from "react";
import { Briefcase, CalendarDays, ChevronRight, Crown, Plus } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { OrgLogo } from "@/components/leave/OrgLogo";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Back, Title } from "@/components/personal/FixedCosts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { Chip, Field, Msg } from "@/components/leave/parts";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { ROLE_LABEL } from "@/lib/leave/permissions";
import { createClient } from "@/lib/supabase/client";
import { COUNTRIES } from "@/lib/holidays/countries";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { useMyBusinessPlan, useMyOrgs } from "@/lib/leave/use-leave";
import { canStartBusiness } from "@/lib/leave/business-plans";
import { formatDate } from "@/lib/utils";
import { fmtDays } from "@/lib/leave/days";

/** The businesses you belong to for vacation and sick leave, and a way to start your own. */
export function LeaveHome() {
  const { loading, setup, orgs, reload } = useMyOrgs();
  const mine = useMyBusinessPlan();
  const canStart = canStartBusiness({ cap: mine.plan.cap, owned: Math.max(mine.plan.owned, orgs.filter((o) => o.org.owner_id === o.me.user_id).length) });
  const [name, setName] = useState("");
  const [country, setCountry] = useState("AW");
  const [onSchedule, setOnSchedule] = useState(true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return setError("Enter a name for the business.");
    setBusy(true); setError(null);
    const r = await createClient().rpc("leave_create_org", { p_name: n, p_country: country, p_on_schedule: onSchedule });
    setBusy(false);
    if (r.error) return setError(leaveMessage(leaveCode(r.error.message)));
    setName(""); setOpen(false);
    await Promise.all([reload(), mine.reload()]);
  }

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-4 p-4 pb-28 md:p-8`}>
      <Back href="/business" text="Business" />
      <Title title="Vacation & sick leave" sub="Who is away, who approves, and how many days are left" icon={CalendarDays} tone="people" chips={!loading && !setup ? <Button type="button" className="h-11 max-sm:w-full" onClick={() => { setError(null); setOpen(true); }} data-testid="leave-start"><Plus className="h-5 w-5" aria-hidden="true" />Start a business</Button> : undefined} />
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
          {open && (
            <BottomSheet title="Start a business" onClose={() => setOpen(false)} testId="leave-create-sheet">
              <p className="mb-3 text-sm text-muted-foreground">{canStart ? "You become its owner. Then add your people by email." : "The free plan has one business. A Business Pro plan adds more."}</p>
              {canStart ? (
              <form onSubmit={create} className="space-y-3" data-testid="leave-create">
                <Msg error={error} />
                <Field id="leave-name" label="Business name"><Input id="leave-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="leave-name" /></Field>
                <Field id="leave-country" label="Country for national holidays"><Select id="leave-country" value={country} onChange={(e) => setCountry(e.target.value)} className="h-12">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
                <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={onSchedule} onChange={(e) => setOnSchedule(e.target.checked)} className="h-5 w-5" data-testid="leave-me-on" /> Include me on the vacation schedule</label>
                <Button type="submit" className="h-11 w-full" disabled={busy} data-testid="leave-create-btn">Create business</Button>
              </form>
              ) : (
              <div className="space-y-3 text-sm" data-testid="leave-upgrade">
                <p className="leading-relaxed">The free plan has one business. To start another, get a Business Pro plan. It covers all your businesses, with more people in each.</p>
                <Link href="/business/leave/plans" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-bold text-primary-foreground" data-testid="leave-upgrade-btn"><Crown className="h-4 w-4" aria-hidden="true" />See Business Pro plans</Link>
              </div>
              )}
            </BottomSheet>
          )}
        </>
      )}
    </div>
  );
}
