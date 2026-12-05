"use client";

import Link from "next/link";
import { useState } from "react";
import { Briefcase, ChevronRight } from "lucide-react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Back, Title } from "@/components/personal/FixedCosts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Msg, Panel, RoleBadge } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { COUNTRIES } from "@/lib/holidays/countries";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { useMyOrgs } from "@/lib/leave/use-leave";
import { fmtDays } from "@/lib/leave/days";

/** The businesses you belong to for vacation and sick leave, and a way to start your own. */
export function LeaveHome() {
  const { loading, setup, orgs, reload } = useMyOrgs();
  const [name, setName] = useState("");
  const [country, setCountry] = useState("AW");
  const [onSchedule, setOnSchedule] = useState(true);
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
    setName("");
    await reload();
  }

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-3 p-4 pb-28 md:p-8`}>
      <Back href="/business" text="Business" />
      <Title title="Vacation & sick leave" sub="Who is away, who approves, and how many days are left" />
      {setup && <Msg error={leaveMessage("setup")} testId="leave-setup" />}
      {loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : !setup && (
        <>
          {orgs.length === 0 ? (
            <EmptyState icon={Briefcase} tone="projects" title="No business yet" testId="leave-empty">Start one below, or sign in with the email address you were invited on.</EmptyState>
          ) : (
            <ul className="space-y-2" data-testid="leave-orgs">
              {orgs.map(({ org, me, left }) => (
                <li key={org.id}>
                  <Link href={`/business/leave/${org.id}`} className="flex min-h-16 items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/50" data-testid="leave-org-link">
                    <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{org.name}</b><span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground"><RoleBadge role={me.role} />{left != null && <span>{fmtDays(left)} days left</span>}</span></span>
                    <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={create} className="contents">
            <Panel title="Start a business" hint="You become its owner. Then add your people by email." testId="leave-create">
              <Msg error={error} />
              <Field id="leave-name" label="Business name"><Input id="leave-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="leave-name" /></Field>
              <Field id="leave-country" label="Country for national holidays"><Select id="leave-country" value={country} onChange={(e) => setCountry(e.target.value)} className="h-12">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
              <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={onSchedule} onChange={(e) => setOnSchedule(e.target.checked)} className="h-5 w-5" data-testid="leave-me-on" /> Include me on the vacation schedule</label>
              <Button type="submit" className="h-11 w-full" disabled={busy} data-testid="leave-create-btn">Create business</Button>
            </Panel>
          </form>
        </>
      )}
    </div>
  );
}
