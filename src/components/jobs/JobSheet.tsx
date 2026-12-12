"use client";

import { useState } from "react";
import { CalendarPlus, CheckCircle2, FileText, Lock, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { useConfirm } from "@/components/ui/confirm";
import { assetKindOf, type JobAsset } from "@/lib/jobs/assets";
import { GoButtons } from "@/components/jobs/job-ui";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/holidays/format";
import { shareInvite } from "@/lib/jobs/invite";
import { confirmMessage, declineMessage, trackingUrl } from "@/lib/jobs/booking";
import { DURATIONS, STATUS_LABEL, clientRow, durationText, endAfter, jobInvite, jobRow, jobsMessage, minutesBetween, validateClient, validateJob, visitMessage, whatsappLink, type Job, type JobClient, type JobStatus } from "@/lib/jobs/jobs";
import { tradeOf, typeOf } from "@/lib/jobs/trades";
import { hhmm } from "@/lib/schedule/shifts";

/** Add or change one job: the client (or a new one), the type of request, the day and time, who does it. A saved job can be sent to the client as a calendar invite or a WhatsApp message. */
export function JobSheet({ assets = [], orgId, orgName, timezone, trade, clients, people, job, date, canInvoice, onInvoice, onComplete, onClose, onSaved, onRefresh }: {
  /** what the business services for its clients */ assets?: JobAsset[]; orgId: string; orgName: string; timezone: string; trade: string | null; clients: JobClient[]; people: { member_id: string; who: string }[];
  job?: Job; date: string; /** Invoices are part of Business Pro */ canInvoice: boolean; onInvoice: (job: Job) => void; onComplete: (job: Job) => void; onClose: () => void; onSaved: (note: string) => void; /** reload the list without closing the sheet */ onRefresh: () => void;
}) {
  const confirm = useConfirm();
  const types = tradeOf(trade)?.types ?? [];
  const assetsOfClient = assets.filter((a) => a.client_id === clientId && (!a.archived || a.id === assetId));
  const assetKind = assetKindOf(trade);
  const first = types[0];
  const [clientId, setClientId] = useState(job?.client_id ?? "");
  const [assetId, setAssetId] = useState(job?.asset_id ?? "");
  const [fresh, setFresh] = useState(!job && clients.filter((c) => !c.archived).length === 0);
  const [nc, setNc] = useState({ name: "", phone: "", email: "", address: "", notes: "" });
  const [kind, setKind] = useState(job?.kind ?? first?.id ?? "");
  const [day, setDay] = useState(job?.job_date ?? date);
  const [start, setStart] = useState(job ? hhmm(job.start_time) : "08:30");
  const [mins, setMins] = useState(job ? minutesBetween(hhmm(job.start_time), hhmm(job.end_time)) : first?.minutes ?? 120);
  const [who, setWho] = useState(job?.member_id ?? "");
  const [address, setAddress] = useState(job?.address ?? "");
  const [notes, setNotes] = useState(job?.notes ?? "");
  const [status, setStatus] = useState<JobStatus>(job?.status ?? "scheduled");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** a booking request the owner has just answered: the sheet stays open so the client can be told */
  const [decided, setDecided] = useState<"scheduled" | "cancelled" | null>(null);
  const waiting = job?.status === "requested" && !decided;
  const picked = clients.find((c) => c.id === clientId);
  const durations = [...new Set([...DURATIONS, mins])].sort((a, b) => a - b);
  const end = endAfter(start, mins);
  const label = typeOf(trade, kind).label;

  const pickKind = (k: string) => { setKind(k); if (!job) setMins(types.find((t) => t.id === k)?.minutes ?? mins); };

  async function save(e: { preventDefault: () => void }, answer?: "scheduled" | "cancelled") {
    e.preventDefault();
    setBusy(true); setError(null);
    const supabase = createClient();
    let cid = clientId;
    if (fresh) {
      const bad = validateClient(nc);
      if (bad) { setBusy(false); return setError(bad); }
      const made = await supabase.from("job_clients").insert({ ...clientRow(nc), org_id: orgId }).select("id").single();
      if (made.error || !made.data) { setBusy(false); return setError(jobsMessage(made.error?.message)); }
      cid = made.data.id as string;
    }
    const input = { client_id: cid, kind, job_date: day, start_time: start, end_time: end, member_id: who, address, notes };
    const bad = validateJob(input);
    if (bad) { setBusy(false); return setError(bad); }
    const row = { ...jobRow(input), asset_id: assetId && assetsOfClient.some((a) => a.id === assetId) ? assetId : null, status: answer ?? status };
    const r = job ? await supabase.from("jobs").update(row).eq("id", job.id) : await supabase.from("jobs").insert({ ...row, org_id: orgId });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    if (answer) {
      setDecided(answer); setStatus(answer); setNote(answer === "scheduled" ? "Confirmed. Tell the client with the WhatsApp button." : "Declined. Tell the client with the WhatsApp button."); onRefresh();
      return;
    }
    onSaved(job ? "Job saved." : fresh ? "Client and job added." : "Job added.");
  }

  async function remove() {
    if (!job) return;
    const yes = await confirm({ title: "Delete this job?", message: `${job.client_name}, ${shortDate(job.job_date)}. Cancel it instead to keep the record.`, confirmLabel: "Delete job", destructive: true });
    if (!yes) return;
    setBusy(true); setError(null);
    const r = await createClient().from("jobs").delete().eq("id", job.id);
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    onSaved("Job deleted.");
  }

  const view = job && picked ? { ...job, client_name: picked.name } : job;
  async function invite() {
    if (!view) return;
    const ics = jobInvite({ ...view, address: address || null, notes: notes || null, start_time: start, end_time: end, job_date: day }, { business: orgName, typeLabel: label, timezone });
    const how = await shareInvite(ics, `${label.toLowerCase().replace(/\W+/g, "-")}-${day}.ics`, `${label} - ${orgName}`);
    if (how === "downloaded") setNote("Invite downloaded. Attach it to a message or email to your client.");
    else if (how === "shared") setNote("Invite shared.");
  }
  const phone = job?.client_phone ?? picked?.phone ?? null;
  const track = job?.request_token ? trackingUrl(window.location.origin, job.request_token) : null;
  const wa = view && track && (decided || job?.status === "scheduled" || job?.status === "cancelled") ? whatsappLink(phone, (decided ?? job?.status) === "cancelled" ? declineMessage({ client: view.client_name, business: orgName, link: track }) : confirmMessage({ client: view.client_name, business: orgName, typeLabel: label, dateText: shortDate(day), time: start, link: track }))
    : view ? whatsappLink(phone, visitMessage({ ...view, address: address || null, start_time: start, end_time: end }, { business: orgName, typeLabel: label, dateText: shortDate(day) })) : "";

  return (
    <BottomSheet title={job ? "Change job" : "New job"} onClose={onClose} testId="job-sheet" tall>
      <form onSubmit={save} className="space-y-3" data-testid="job-form">
        <Msg error={error} note={note} testId="job" />
        {waiting && (
          <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-amber-950 dark:bg-amber-950 dark:text-amber-50" data-testid="job-request">
            <p className="text-sm font-semibold">Booking request from {job?.client_name}</p>
            <p className="text-[13px]">Not booked yet. Pick who does it and adjust the time if needed, then confirm. Declining frees the time.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="dangerOutline" className="h-11" disabled={busy} onClick={(e) => void save(e, "cancelled")} data-testid="job-decline">Decline</Button>
              <Button type="button" className="h-11" disabled={busy} onClick={(e) => void save(e, "scheduled")} data-testid="job-confirm">Confirm</Button>
            </div>
          </div>
        )}
        {fresh ? (
          <div className="space-y-2 rounded-xl border bg-muted/30 p-3" data-testid="job-newclient">
            <div className="flex items-center justify-between"><b className="text-sm">New client</b>{clients.some((c) => !c.archived) && <Button type="button" variant="ghost" size="sm" className="h-9" onClick={() => setFresh(false)}>Choose existing</Button>}</div>
            <Input value={nc.name} maxLength={120} onChange={(e) => setNc({ ...nc, name: e.target.value })} className="h-12" placeholder="Name" aria-label="Client name" autoFocus data-testid="nc-name" />
            <Input type="tel" value={nc.phone} maxLength={40} onChange={(e) => setNc({ ...nc, phone: e.target.value })} className="h-12" placeholder="Phone or WhatsApp" aria-label="Client phone" data-testid="nc-phone" />
            <Input value={nc.address} maxLength={200} onChange={(e) => setNc({ ...nc, address: e.target.value })} className="h-12" placeholder="Address" aria-label="Client address" data-testid="nc-address" />
          </div>
        ) : (
          <Field id="jb-client" label="Client">
            <Select id="jb-client" value={clientId} onChange={(e) => { if (e.target.value === "__new") { setFresh(true); setClientId(""); } else { setClientId(e.target.value); const one = assets.filter((a) => a.client_id === e.target.value && !a.archived); setAssetId(one.length === 1 ? one[0].id : ""); } }} className="h-12" data-testid="jb-client">
              <option value="">Choose a client</option>
              {clients.filter((c) => !c.archived || c.id === clientId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="__new">Add a new client…</option>
            </Select>
          </Field>
        )}
        {assetsOfClient.length > 0 && (
          <Field id="jb-asset" label={assetKind.noun}>
            <Select id="jb-asset" value={assetId} onChange={(e) => setAssetId(e.target.value)} className="h-12" data-testid="jb-asset"><option value="">Not set</option>{assetsOfClient.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Select>
          </Field>
        )}
        <Tabs label="Type of request" semantics="group" size="md" fullWidth value={kind} onChange={pickKind} testIdPrefix="jb-kind" options={types.map((t) => ({ id: t.id, label: t.label }))} />
        <div className="grid grid-cols-2 gap-2">
          <Field id="jb-date" label="Day" className="min-w-0"><Input id="jb-date" type="date" value={day} onChange={(e) => setDay(e.target.value)} className="h-12 w-full min-w-0 max-w-full appearance-none" data-testid="jb-date" /></Field>
          <Field id="jb-start" label="Starts" className="min-w-0"><Input id="jb-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="h-12 w-full min-w-0 max-w-full appearance-none" data-testid="jb-start" /></Field>
        </div>
        <Field id="jb-mins" label={`How long (ends ${end})`}><Select id="jb-mins" value={mins} onChange={(e) => setMins(Number(e.target.value))} className="h-12" data-testid="jb-mins">{durations.map((d) => <option key={d} value={d}>{durationText(d)}</option>)}</Select></Field>
        <Field id="jb-who" label="Who does the job"><Select id="jb-who" value={who} onChange={(e) => setWho(e.target.value)} className="h-12" data-testid="jb-who"><option value="">Not assigned yet</option>{people.map((p) => <option key={p.member_id} value={p.member_id}>{p.who}</option>)}</Select></Field>
        <Field id="jb-address" label={`Address${picked?.address && !address ? ` (${picked.address})` : ""}`}><Input id="jb-address" value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} className="h-12" placeholder={picked?.address ?? "Where the job is"} data-testid="jb-address" /></Field>
        <Field id="jb-notes" label="Note (optional)"><Input id="jb-notes" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} className="h-12" placeholder="18,000 BTU split, second floor" data-testid="jb-notes" /></Field>
        {job && <Field id="jb-status" label="Status"><Select id="jb-status" value={status} onChange={(e) => setStatus(e.target.value as JobStatus)} className="h-12" data-testid="jb-status">{(Object.keys(STATUS_LABEL) as JobStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}</Select></Field>}
        {job && job.status !== "cancelled" && job.status !== "requested" && (
          <Button type="button" variant="tint" className="h-11 w-full gap-2" onClick={() => onComplete(job)} data-testid="job-complete"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{job.status === "done" ? "See what was filled in" : "Finish job and add photos"}</Button>
        )}
        {job && (
          <Button type="button" variant="tint" className="h-11 w-full gap-2" onClick={() => (canInvoice ? onInvoice({ ...job, kind, job_date: day, start_time: start, end_time: end }) : setError("Invoices are part of Business Pro."))} data-testid="job-invoice">
            {canInvoice ? <FileText className="h-4 w-4" aria-hidden="true" /> : <Lock className="h-4 w-4" aria-hidden="true" />}Create invoice
          </Button>
        )}
        {job && <GoButtons address={address || job.client_address} phone={phone} name={job.client_name} />}
        {job && (
          <div className="grid grid-cols-2 gap-2" data-testid="job-tell">
            <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => void invite()} data-testid="job-invite"><CalendarPlus className="h-4 w-4" aria-hidden="true" />Calendar invite</Button>
            <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => window.open(wa, "_blank", "noopener")} data-testid="job-whatsapp"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</Button>
          </div>
        )}
        <div className="flex gap-2 pt-1">
          {job && <Button type="button" variant="dangerOutline" className="h-11" disabled={busy} onClick={() => void remove()} data-testid="jb-delete">Delete</Button>}
          <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="jb-save">{job ? "Save changes" : "Add job"}</Button>
        </div>
      </form>
    </BottomSheet>
  );
}
