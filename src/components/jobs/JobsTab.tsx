"use client";

import { useMemo, useState } from "react";
import { CalendarCheck, ClipboardList, ImagePlus, Lock, Plus, Users, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Tabs } from "@/components/ui/tabs";
import { Msg } from "@/components/leave/parts";
import { BookingSheet } from "@/components/jobs/BookingSheet";
import { CompleteSheet } from "@/components/jobs/CompleteSheet";
import { FieldsSheet } from "@/components/jobs/FieldsSheet";
import { ClientsSheet } from "@/components/jobs/ClientsSheet";
import { InvoicesPanel } from "@/components/jobs/InvoicesPanel";
import type { InvoiceStart } from "@/components/jobs/InvoiceSheet";
import { JobSheet } from "@/components/jobs/JobSheet";
import { MaterialsPanel } from "@/components/jobs/MaterialsPanel";
import { RevenuePanel } from "@/components/jobs/RevenuePanel";
import { JobCard } from "@/components/jobs/job-ui";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/holidays/format";
import { canManageJobs, clientRoom, endAfter, jobsMessage, minutesBetween, type Job } from "@/lib/jobs/jobs";
import { round2 } from "@/lib/jobs/invoice";
import { useInvoices, useMaterials } from "@/lib/jobs/use-invoices";
import { TRADES, tradeOf, typeOf } from "@/lib/jobs/trades";
import { useClients, useFields, useJobs, usePeople } from "@/lib/jobs/use-jobs";
import { FREE_CLIENTS } from "@/lib/leave/plan";
import type { OrgState } from "@/lib/leave/use-leave";
import { addDaysISO } from "@/lib/utils";

type Range = "today" | "upcoming" | "past";
type Section = "jobs" | "invoices" | "materials" | "revenue";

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
  const [section, setSection] = useState<Section>("jobs");
  const [invoiceStart, setInvoiceStart] = useState<InvoiceStart | null>(null);
  const [range, setRange] = useState<Range>("today");
  const [open, setOpen] = useState<{ job?: Job } | null>(null);
  const [clientsOpen, setClientsOpen] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [completing, setCompleting] = useState<Job | null>(null);
  /** the owner is choosing the kind of work again */
  const [changing, setChanging] = useState(false);
  /** the kind of work tapped in the picker; nothing is saved until it is confirmed */
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const jobs = useJobs(org.id, addDaysISO(s.today, -30), addDaysISO(s.today, 90));
  const clients = useClients(org.id, manager);
  const people = usePeople(org.id, manager);
  const fields = useFields(org.id);
  const unlimited = s.features.jobs_unlimited;
  const pro = s.features.invoicing;
  const invoices = useInvoices(org.id, manager && pro);
  const materials = useMaterials(org.id, manager && pro);
  const active = clients.clients.filter((c) => !c.archived).length;
  const room = clientRoom(active, unlimited);

  const shown = useMemo(() => {
    const list = jobs.jobs.filter((j) => (range === "today" ? j.job_date === s.today : range === "upcoming" ? j.job_date > s.today : j.job_date < s.today));
    return range === "past" ? [...list].reverse() : list;
  }, [jobs.jobs, range, s.today]);
  const requests = useMemo(() => jobs.jobs.filter((j) => j.status === "requested" && j.job_date >= s.today), [jobs.jobs, s.today]);
  const groups = useMemo(() => {
    const m = new Map<string, Job[]>();
    for (const j of shown) m.set(j.job_date, [...(m.get(j.job_date) ?? []), j]);
    return [...m.entries()];
  }, [shown]);
  const count = (r: Range) => jobs.jobs.filter((j) => (r === "today" ? j.job_date === s.today : r === "upcoming" ? j.job_date > s.today : j.job_date < s.today)).length;

  function invoiceFromJob(j: Job) {
    const hours = round2(minutesBetween(j.start_time.slice(0, 5), j.end_time.slice(0, 5) || endAfter(j.start_time.slice(0, 5), 60)) / 60);
    setOpen(null);
    setInvoiceStart({ client_id: j.client_id, job_id: j.id, lines: [{ kind: "labor", description: `${typeOf(org.trade, j.kind).label}, ${shortDate(j.job_date)}`, qty: String(hours), unit_price: "" }] });
    setSection("invoices");
  }
  const changed = (n?: string) => { if (n) { setNote(n); setError(null); } void invoices.reload(); void materials.reload(); };

  async function pickTrade(id: string) {
    setBusy(true); setError(null);
    const r = await createClient().rpc("jobs_set_trade", { p_org: org.id, p_trade: id });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    await s.reload();
    setChanging(false); setPicked(null);
  }

  if (jobs.setup) return <EmptyState icon={Wrench} tone="projects" title="Jobs are not set up yet" testId="jobs-setup">The owner needs to run supabase/migration_jobs_1.sql in the Supabase SQL Editor.</EmptyState>;

  if (!trade || (changing && owner)) {
    return (
      <div className="space-y-3" data-testid="jobs-trade">
        <Msg error={error} testId="jobs" />
        {owner ? (
          <SetupCard icon={Wrench} title="What kind of work do you do?" help={trade ? "Your jobs keep the type they have. Only new jobs and the booking link use the new types." : "This sets the types of request you can book. You can change it later."} bodyClassName="grid gap-2 sm:grid-cols-2">
            {trade && <Button type="button" variant="ghost" className="h-11 justify-start sm:col-span-2" disabled={busy} onClick={() => { setChanging(false); setPicked(null); }} data-testid="trade-back">Back to Jobs</Button>}
            {TRADES.map((t) => (
              <Button key={t.id} type="button" variant={(picked ?? trade?.id) === t.id ? "tint" : "outline"} aria-pressed={(picked ?? trade?.id) === t.id} disabled={busy} onClick={() => setPicked(t.id)} className="h-auto min-h-14 flex-col items-start gap-0 whitespace-normal rounded-xl px-3 py-2 text-left" data-testid={`trade-${t.id}`}>
                <b className="text-[15px]">{t.label}{t.id === trade?.id ? " (current)" : ""}</b><span className="text-[13px] font-normal text-muted-foreground">{t.hint}</span>
              </Button>
            ))}
            <div className="flex gap-2 pt-1 sm:col-span-2">
              {trade && <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => { setChanging(false); setPicked(null); }} data-testid="trade-cancel">Cancel</Button>}
              <Button type="button" className="h-11 flex-1" disabled={busy || !picked || picked === trade?.id} onClick={() => picked && void pickTrade(picked)} data-testid="trade-confirm">{picked ? `Use ${TRADES.find((x) => x.id === picked)?.label}` : "Choose one"}</Button>
            </div>
          </SetupCard>
        ) : <EmptyState icon={Wrench} tone="projects" title="Jobs are not set up yet" testId="jobs-wait">Ask the owner to choose the kind of work this business does.</EmptyState>}
      </div>
    );
  }

  const add = () => setOpen({});
  const lockedPanel = (
    <EmptyState icon={Lock} tone="spend" title="Invoices are part of Business Pro" testId="jobs-pro">
      Business Pro adds invoices and receipts, your booking link for clients, your materials list, sending to clients on WhatsApp or email, monthly revenue and statements, and unlimited clients.
    </EmptyState>
  );
  return (
    <div className="space-y-3" data-testid="leave-jobs-tab">
      <Msg error={error} note={note} testId="jobs" />
      <SetupCard icon={Wrench} title="Jobs" help={trade.label} data-testid="jobs-card"
        end={manager ? <HeaderChip>{unlimited ? `${active} clients` : `${active} of ${FREE_CLIENTS} clients`}</HeaderChip> : undefined} bodyClassName="space-y-3">
        {owner && <Button type="button" variant="ghost" size="sm" className="h-9 justify-start px-2 text-[13px]" onClick={() => setChanging(true)} data-testid="jobs-change-trade">Type of work: {trade.label}. Change</Button>}
        {manager && (
          <Tabs label="Jobs section" semantics="group" size="sm" fullWidth value={section} onChange={(v) => setSection(v as Section)} testIdPrefix="jobs-section"
            options={[{ id: "jobs", label: "Jobs" }, { id: "invoices", label: "Invoices" }, { id: "materials", label: "Materials" }, { id: "revenue", label: "Revenue" }]} />
        )}
        {section === "invoices" && manager ? (pro ? <InvoicesPanel key={invoiceStart ? "start" : "plain"} org={org} owner={owner} clients={clients.clients} materials={materials.materials} invoices={invoices.invoices} start={invoiceStart} onStartUsed={() => setInvoiceStart(null)} onChanged={changed} /> : lockedPanel)
          : section === "revenue" && manager ? (pro ? <RevenuePanel org={org} clients={clients.clients} invoices={invoices.invoices} /> : lockedPanel)
          : section === "materials" && manager ? (pro ? <MaterialsPanel orgId={org.id} currency={org.currency ?? "AWG"} materials={materials.materials} onChanged={changed} /> : lockedPanel) : <>
        {manager && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="h-11 gap-2" onClick={add} data-testid="jobs-new"><Plus className="h-4 w-4" aria-hidden="true" />New job</Button>
            <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => setClientsOpen(true)} data-testid="jobs-clients"><Users className="h-4 w-4" aria-hidden="true" />Clients</Button>
            <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => setFormOpen(true)} data-testid="jobs-form"><ClipboardList className="h-4 w-4" aria-hidden="true" />Job form</Button>
            <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => setBookingOpen(true)} data-testid="jobs-booking"><CalendarCheck className="h-4 w-4" aria-hidden="true" />Booking link</Button>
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
        {manager && requests.length > 0 && (
          <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50/60 p-3 dark:border-amber-800 dark:bg-amber-950/40" data-testid="jobs-requests">
            <p className="text-sm font-bold">Booking requests ({requests.length})</p>
            {requests.map((j) => <JobCard key={j.id} j={j} trade={org.trade} onOpen={() => setOpen({ job: j })} />)}
          </div>
        )}
        <Tabs label="Which jobs" semantics="group" size="sm" fullWidth value={range} onChange={(v) => setRange(v as Range)} testIdPrefix="jobs-range"
          options={[{ id: "today", label: `Today${count("today") ? ` ${count("today")}` : ""}` }, { id: "upcoming", label: `Upcoming${count("upcoming") ? ` ${count("upcoming")}` : ""}` }, { id: "past", label: "Past" }]} />
        <div className="space-y-3" data-testid="jobs-list">
          {groups.map(([date, list]) => (
            <div key={date} className="space-y-2">
              {range !== "today" && <p className="text-sm font-bold">{shortDate(date)}</p>}
              {list.map((j) => <JobCard key={j.id} j={j} trade={org.trade} onOpen={manager ? () => setOpen({ job: j }) : j.status === "cancelled" ? undefined : () => setCompleting(j)} />)}
            </div>
          ))}
          {shown.length === 0 && !jobs.loading && (
            <p className="rounded-xl bg-muted/50 p-3 text-center text-sm text-muted-foreground" data-testid="jobs-empty">
              {range === "today" ? "No jobs today." : range === "upcoming" ? "Nothing booked after today." : "No jobs in the last 30 days."}{manager && range !== "past" ? " Tap New job to book one." : ""}
            </p>
          )}
        </div>
        </>}
      </SetupCard>
      {open && (
        <JobSheet orgId={org.id} orgName={org.name} timezone={org.timezone} trade={org.trade ?? null} clients={clients.clients} people={people} job={open.job} canInvoice={pro} onInvoice={invoiceFromJob} onComplete={(j) => { setOpen(null); setCompleting(j); }} date={range === "past" ? s.today : range === "upcoming" ? addDaysISO(s.today, 1) : s.today}
          onClose={() => setOpen(null)} onRefresh={() => void jobs.reload()} onSaved={(n) => { setOpen(null); setNote(n); setError(null); void jobs.reload(); void clients.reload(); }} />
      )}
      {formOpen && <FieldsSheet orgId={org.id} trade={org.trade ?? null} fields={fields.fields} onClose={() => setFormOpen(false)} onChanged={() => void fields.reload()} />}
      {completing && <CompleteSheet orgId={org.id} job={completing} trade={org.trade ?? null} fields={fields.fields} onClose={() => setCompleting(null)} onDone={(n) => { setCompleting(null); setNote(n); setError(null); void jobs.reload(); }} />}
      {bookingOpen && <BookingSheet orgId={org.id} orgName={org.name} trade={org.trade ?? null} pro={s.features.booking} onClose={() => setBookingOpen(false)} onSaved={(n) => { setBookingOpen(false); setNote(n); setError(null); }} />}
      {clientsOpen && <ClientsSheet orgId={org.id} clients={clients.clients} unlimited={unlimited} onClose={() => setClientsOpen(false)} onChanged={() => void clients.reload()} />}
    </div>
  );
}
