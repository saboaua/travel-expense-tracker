"use client";

import { useMemo, useState } from "react";
import { ImagePlus, Plus, Users, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Tabs } from "@/components/ui/tabs";
import { Msg } from "@/components/leave/parts";
import { ClientsSheet } from "@/components/jobs/ClientsSheet";
import { JobSheet } from "@/components/jobs/JobSheet";
import { JobCard } from "@/components/jobs/job-ui";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/holidays/format";
import { canManageJobs, clientRoom, jobsMessage, type Job } from "@/lib/jobs/jobs";
import { TRADES, tradeOf } from "@/lib/jobs/trades";
import { useClients, useJobs, usePeople } from "@/lib/jobs/use-jobs";
import { FREE_CLIENTS } from "@/lib/leave/plan";
import type { OrgState } from "@/lib/leave/use-leave";
import { addDaysISO } from "@/lib/utils";

type Range = "today" | "upcoming" | "past";

/**
 * The jobs of a business: what is booked, for which client, and who does it. Owners, HR and approvers keep the clients and the jobs; everyone else sees the jobs given to them.
 * The owner first picks the kind of work (air conditioning, pool service...), which sets the job types.
 */
export function JobsTab({ s, goManage }: { s: OrgState; goManage: () => void }) {
  const org = s.org!;
  const me = s.me!;
  const manager = canManageJobs(me.role);
  const owner = me.role === "owner";
  const trade = tradeOf(org.trade);
  const [range, setRange] = useState<Range>("today");
  const [open, setOpen] = useState<{ job?: Job } | null>(null);
  const [clientsOpen, setClientsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const jobs = useJobs(org.id, addDaysISO(s.today, -30), addDaysISO(s.today, 90));
  const clients = useClients(org.id, manager);
  const people = usePeople(org.id, manager);
  const unlimited = s.features.jobs_unlimited;
  const active = clients.clients.filter((c) => !c.archived).length;
  const room = clientRoom(active, unlimited);

  const shown = useMemo(() => {
    const list = jobs.jobs.filter((j) => (range === "today" ? j.job_date === s.today : range === "upcoming" ? j.job_date > s.today : j.job_date < s.today));
    return range === "past" ? [...list].reverse() : list;
  }, [jobs.jobs, range, s.today]);
  const groups = useMemo(() => {
    const m = new Map<string, Job[]>();
    for (const j of shown) m.set(j.job_date, [...(m.get(j.job_date) ?? []), j]);
    return [...m.entries()];
  }, [shown]);
  const count = (r: Range) => jobs.jobs.filter((j) => (r === "today" ? j.job_date === s.today : r === "upcoming" ? j.job_date > s.today : j.job_date < s.today)).length;

  async function pickTrade(id: string) {
    setBusy(true); setError(null);
    const r = await createClient().rpc("jobs_set_trade", { p_org: org.id, p_trade: id });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    await s.reload();
  }

  if (jobs.setup) return <EmptyState icon={Wrench} tone="projects" title="Jobs are not set up yet" testId="jobs-setup">The owner needs to run supabase/migration_jobs_1.sql in the Supabase SQL Editor.</EmptyState>;

  if (!trade) {
    return (
      <div className="space-y-3" data-testid="jobs-trade">
        <Msg error={error} testId="jobs" />
        {owner ? (
          <SetupCard icon={Wrench} title="What kind of work do you do?" help="This sets the types of request you can book. You can change it later." bodyClassName="grid gap-2 sm:grid-cols-2">
            {TRADES.map((t) => (
              <Button key={t.id} type="button" variant="outline" disabled={busy} onClick={() => void pickTrade(t.id)} className="h-auto min-h-14 flex-col items-start gap-0 whitespace-normal rounded-xl px-3 py-2 text-left" data-testid={`trade-${t.id}`}>
                <b className="text-[15px]">{t.label}</b><span className="text-[13px] font-normal text-muted-foreground">{t.hint}</span>
              </Button>
            ))}
          </SetupCard>
        ) : <EmptyState icon={Wrench} tone="projects" title="Jobs are not set up yet" testId="jobs-wait">Ask the owner to choose the kind of work this business does.</EmptyState>}
      </div>
    );
  }

  const add = () => setOpen({});
  return (
    <div className="space-y-3" data-testid="leave-jobs-tab">
      <Msg error={error} note={note} testId="jobs" />
      <SetupCard icon={Wrench} title="Jobs" help={trade.label} data-testid="jobs-card"
        end={manager ? <HeaderChip>{unlimited ? `${active} clients` : `${active} of ${FREE_CLIENTS} clients`}</HeaderChip> : undefined} bodyClassName="space-y-3">
        {manager && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="h-11 gap-2" onClick={add} data-testid="jobs-new"><Plus className="h-4 w-4" aria-hidden="true" />New job</Button>
            <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => setClientsOpen(true)} data-testid="jobs-clients"><Users className="h-4 w-4" aria-hidden="true" />Clients</Button>
          </div>
        )}
        {manager && room.full && <p className="rounded-xl bg-amber-50 p-3 text-[13px] text-amber-950 dark:bg-amber-950 dark:text-amber-50" data-testid="jobs-full">The free plan holds {FREE_CLIENTS} clients. Archive one you no longer need, or upgrade to Business Pro for no limit.</p>}
        {manager && !org.logo && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted/50 p-3 text-[13px]" data-testid="jobs-logo">
            <ImagePlus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 basis-40">Add your logo. It shows on your booking link, invoices and receipts.</span>
            <Button type="button" variant="outline" size="sm" className="h-9" onClick={goManage} data-testid="jobs-logo-add">Add logo</Button>
          </div>
        )}
        <Tabs label="Which jobs" semantics="group" size="sm" fullWidth value={range} onChange={(v) => setRange(v as Range)} testIdPrefix="jobs-range"
          options={[{ id: "today", label: `Today${count("today") ? ` ${count("today")}` : ""}` }, { id: "upcoming", label: `Upcoming${count("upcoming") ? ` ${count("upcoming")}` : ""}` }, { id: "past", label: "Past" }]} />
        <div className="space-y-3" data-testid="jobs-list">
          {groups.map(([date, list]) => (
            <div key={date} className="space-y-2">
              {range !== "today" && <p className="text-sm font-bold">{shortDate(date)}</p>}
              {list.map((j) => <JobCard key={j.id} j={j} trade={org.trade} onOpen={manager ? () => setOpen({ job: j }) : undefined} />)}
            </div>
          ))}
          {shown.length === 0 && !jobs.loading && (
            <p className="rounded-xl bg-muted/50 p-3 text-center text-sm text-muted-foreground" data-testid="jobs-empty">
              {range === "today" ? "No jobs today." : range === "upcoming" ? "Nothing booked after today." : "No jobs in the last 30 days."}{manager && range !== "past" ? " Tap New job to book one." : ""}
            </p>
          )}
        </div>
      </SetupCard>
      {open && (
        <JobSheet orgId={org.id} orgName={org.name} timezone={org.timezone} trade={org.trade ?? null} clients={clients.clients} people={people} job={open.job} date={range === "past" ? s.today : range === "upcoming" ? addDaysISO(s.today, 1) : s.today}
          onClose={() => setOpen(null)} onSaved={(n) => { setOpen(null); setNote(n); setError(null); void jobs.reload(); void clients.reload(); }} />
      )}
      {clientsOpen && <ClientsSheet orgId={org.id} clients={clients.clients} unlimited={unlimited} onClose={() => setClientsOpen(false)} onChanged={() => void clients.reload()} />}
    </div>
  );
}
