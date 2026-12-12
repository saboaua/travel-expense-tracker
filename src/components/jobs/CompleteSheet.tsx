"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, MapPin, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { Field, Msg } from "@/components/leave/parts";
import { ReportSheet } from "@/components/jobs/ReportSheet";
import { GoButtons, StatusPill } from "@/components/jobs/job-ui";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/holidays/format";
import { MAX_PHOTOS, answersPayload, fieldsFor, validateForm, valuesFromAnswers, type Answers, type JobField } from "@/lib/jobs/fields";
import { durationText, jobsMessage, workedMinutes, type Job } from "@/lib/jobs/jobs";
import { specLine } from "@/lib/jobs/assets";
import { photoLinks, removeJobPhoto, uploadJobPhoto } from "@/lib/jobs/photos";
import { typeOf } from "@/lib/jobs/trades";

// eslint-disable-next-line @next/next/no-img-element -- a private, signed link that next/image could not fetch
const Thumb = ({ src }: { src: string }) => <img src={src} alt="Job photo" className="h-full w-full object-cover" />;

/**
 * Finishing a job, for the person it was given to (and managers): the owner's questions, photos, and a comments box. A finished job opens again with its answers, so it can be corrected.
 */
export function CompleteSheet({ orgId, job, trade, fields, onClose, onDone, onStarted, reports = false, autoEmail = false }: { /** service reports are on (Business Pro) */ reports?: boolean; /** email the report as soon as the job is finished */ autoEmail?: boolean; orgId: string; job: Job; trade: string | null; fields: JobField[]; onClose: () => void; onDone: (note: string) => void; onStarted?: () => void }) {
  const mine = fieldsFor(fields, job.kind);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [notes, setNotes] = useState("");
  const [links, setLinks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(job.status === "done");
  const [busy, setBusy] = useState(false);
  /** the report sheet, with the note to give once it is closed */
  const [sending, setSending] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(job.started_at ?? null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = useRef<{ field: string; el: HTMLInputElement | null }>({ field: "", el: null });
  /** photos already saved with the job: leaving them out of the form does not delete the file until the form is saved */
  const saved = useRef<Set<string>>(new Set());
  const [asset, setAsset] = useState<{ label: string; specs: Record<string, string>; access: string | null; address: string | null } | null>(null);
  const where = job.address || asset?.address || job.client_address;

  useEffect(() => {
    if (!job.asset_id) return;
    let live = true;
    void createClient().rpc("jobs_asset_of", { p_job: job.id }).then((r) => { if (live && !r.error) setAsset((r.data ?? null) as typeof asset); });
    return () => { live = false; };
  }, [job.id, job.asset_id]);

  useEffect(() => {
    if (job.status !== "done") return;
    let live = true;
    void createClient().rpc("jobs_report", { p_job: job.id }).then((r) => {
      if (!live) return;
      const d = r.data as { answers: Answers; notes: string | null } | null;
      if (d) {
        const v = valuesFromAnswers(d.answers);
        saved.current = new Set(Object.values(v).flatMap((x) => (Array.isArray(x) ? (x as string[]) : [])));
        setValues(v); setNotes(d.notes ?? "");
      }
      setLoading(false);
    });
    return () => { live = false; };
  }, [job.id, job.status]);

  const paths = Object.values(values).flatMap((v) => (Array.isArray(v) ? (v as string[]) : []));
  const key = paths.join("|");
  useEffect(() => {
    let live = true;
    void photoLinks(paths.filter((p) => !links[p])).then((l) => { if (live && Object.keys(l).length) setLinks((x) => ({ ...x, ...l })); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `paths`
  }, [key]);

  const set = (id: string, v: unknown) => setValues((x) => ({ ...x, [id]: v }));
  async function add(fieldId: string, files: FileList | null) {
    if (!files || files.length === 0) return;
    const have = (values[fieldId] as string[] | undefined) ?? [];
    const room = MAX_PHOTOS - have.length;
    if (room <= 0) return setError(`Up to ${MAX_PHOTOS} photos for each question.`);
    setUploading(true); setError(null);
    try {
      const added: string[] = [];
      for (const f of Array.from(files).slice(0, room)) added.push(await uploadJobPhoto(orgId, job.id, f));
      set(fieldId, [...have, ...added]);
    } catch { setError("A photo could not be uploaded. Check your connection and try again."); }
    setUploading(false);
  }
  async function drop(fieldId: string, path: string) {
    set(fieldId, ((values[fieldId] as string[]) ?? []).filter((p) => p !== path));
    if (!saved.current.has(path)) void removeJobPhoto(path);
  }

  async function start() {
    setBusy(true); setError(null);
    const r = await createClient().rpc("jobs_start", { p_job: job.id });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    setStartedAt(typeof r.data === "string" ? r.data : new Date().toISOString());
    onStarted?.();
  }
  async function finish(e: React.FormEvent) {
    e.preventDefault();
    const bad = validateForm(mine, values);
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const r = await createClient().rpc("jobs_finish", { p_job: job.id, p_answers: answersPayload(mine, values), p_notes: notes });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    const msg = job.status === "done" ? "Job updated." : "Job finished.";
    if (reports && job.status !== "done") return setSending(msg);
    onDone(msg);
  }

  const done = job.status === "done";
  if (sending !== null) return <ReportSheet jobId={job.id} clientName={job.client_name} autoEmail={autoEmail && sending !== ""} onClose={() => onDone(sending)} />;
  return (
    <BottomSheet title={done ? "Finished job" : "Finish job"} onClose={onClose} testId="complete-sheet" tall>
      <form onSubmit={finish} className="space-y-4" data-testid="complete-form">
        <div className="space-y-1 rounded-xl bg-muted/50 p-3">
          <div className="flex items-center justify-between gap-2"><b className="text-[15px]">{job.client_name}</b><StatusPill status={job.status} /></div>
          <p className="text-sm">{typeOf(trade, job.kind).label} · {shortDate(job.job_date)} · {job.start_time.slice(0, 5)}</p>
          {where && <p className="flex items-center gap-1 text-[13px] text-muted-foreground"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{where}</p>}
          {job.notes && <p className="text-[13px] text-muted-foreground">{job.notes}</p>}
          {asset && (
            <div className="rounded-lg bg-card p-2 text-[13px]" data-testid="job-asset">
              <b>{asset.label}</b>{specLine(asset, trade) ? <span className="text-muted-foreground"> · {specLine(asset, trade)}</span> : null}
              {asset.access && <p className="mt-0.5 font-medium">How to get in: {asset.access}</p>}
            </div>
          )}
          <GoButtons address={where} phone={job.client_phone} name={job.client_name} />
          {startedAt ? (
            <p className="text-[13px] text-muted-foreground" data-testid="job-timing">Started {new Date(startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}{workedMinutes(startedAt, job.done_at) != null ? `. Took ${durationText(workedMinutes(startedAt, job.done_at)!)}.` : ""}</p>
          ) : job.status === "scheduled" ? (
            <Button type="button" className="h-11 gap-2" disabled={busy} onClick={() => void start()} data-testid="job-start"><Play className="h-4 w-4" aria-hidden="true" />Start job</Button>
          ) : null}
        </div>
        <Msg error={error} testId="complete" />
        {loading ? <div className="h-24 animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading" /> : <>
          {mine.map((f) => (
            <Field key={f.id} id={`cf-${f.id}`} label={`${f.label}${f.required ? " *" : ""}`}>
              {f.field_type === "text" && <Input id={`cf-${f.id}`} value={String(values[f.id] ?? "")} maxLength={500} onChange={(e) => set(f.id, e.target.value)} className="h-12" />}
              {f.field_type === "number" && <Input id={`cf-${f.id}`} value={String(values[f.id] ?? "")} inputMode="decimal" onChange={(e) => set(f.id, e.target.value)} className="h-12" />}
              {f.field_type === "choice" && <Select id={`cf-${f.id}`} value={String(values[f.id] ?? "")} onChange={(e) => set(f.id, e.target.value)} className="h-12"><option value="">Choose</option>{f.options.map((o) => <option key={o} value={o}>{o}</option>)}</Select>}
              {f.field_type === "yesno" && <Tabs label={f.label} semantics="group" size="md" fullWidth value={values[f.id] === true ? "yes" : values[f.id] === false ? "no" : ""} onChange={(v) => set(f.id, v === "yes")} options={[{ id: "yes", label: "Yes" }, { id: "no", label: "No" }]} />}
              {f.field_type === "photo" && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {((values[f.id] as string[] | undefined) ?? []).map((p) => (
                      <div key={p} className="relative h-20 w-20 overflow-hidden rounded-xl border bg-muted">
                        {links[p] ? <Thumb src={links[p]} /> : <div className="h-full w-full animate-pulse" />}
                        <Button type="button" variant="onBrandDanger" size="icon" className="absolute right-0.5 top-0.5 h-6 w-6 md:h-6 md:w-6" aria-label="Remove photo" onClick={() => void drop(f.id, p)}><X className="h-3 w-3" /></Button>
                      </div>
                    ))}
                  </div>
                  <Button type="button" variant="outline" className="h-11 gap-2" disabled={uploading || ((values[f.id] as string[] | undefined)?.length ?? 0) >= MAX_PHOTOS} onClick={() => { pick.current.field = f.id; pick.current.el?.click(); }} data-testid="complete-photo"><Camera className="h-4 w-4" aria-hidden="true" />{uploading ? "Uploading..." : "Add photos"}</Button>
                </div>
              )}
            </Field>
          ))}
          <input ref={(el) => { pick.current.el = el; }} type="file" accept="image/*" multiple hidden onChange={(e) => { const id = pick.current.field; const files = e.target.files; void add(id, files).then(() => { e.target.value = ""; }); }} data-testid="complete-file" />
          <Field id="cf-notes" label="Comments"><Textarea id="cf-notes" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} className="min-h-24" placeholder="Anything the owner should know" data-testid="complete-notes" /></Field>
        </>}
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={onClose}>Close</Button>
          {done && reports && <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => setSending("")} data-testid="complete-report">Send report</Button>}
          <Button type="submit" className="h-11 flex-1 gap-2" disabled={busy || loading || uploading} data-testid="complete-save"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{done ? "Save changes" : "Finish job"}</Button>
        </div>
      </form>
    </BottomSheet>
  );
}
