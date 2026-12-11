"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { useConfirm } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { FIELD_TYPES, fieldRow, fieldTypeLabel, missingSuggested, validateField, type FieldInput, type FieldType, type JobField } from "@/lib/jobs/fields";
import { jobsMessage } from "@/lib/jobs/jobs";
import { tradeOf, typeOf } from "@/lib/jobs/trades";

const blank: FieldInput = { label: "", field_type: "text", options: "", required: false, kind: "" };

/** The job form: what the person in the field is asked when they finish a job. The owner or a manager adds, changes, orders and removes the fields. There is always a comments box besides. */
export function FieldsSheet({ orgId, trade, fields, onClose, onChanged }: { orgId: string; trade: string | null; fields: JobField[]; onClose: () => void; onChanged: () => void }) {
  const confirm = useConfirm();
  const types = tradeOf(trade)?.types ?? [];
  const [edit, setEdit] = useState<JobField | "new" | null>(null);
  const [form, setForm] = useState<FieldInput>(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const list = [...fields].sort((a, b) => a.sort - b.sort);
  const suggested = missingSuggested(trade, fields);
  const nextSort = () => list.reduce((m, f) => Math.max(m, f.sort), 0) + 1;
  const appliesTo = (f: JobField) => (f.kind ? typeOf(trade, f.kind).label : "All types");

  const open = (f: JobField | "new") => {
    setError(null); setNote(null);
    setForm(f === "new" ? blank : { label: f.label, field_type: f.field_type, options: f.options.join(", "), required: f.required, kind: f.kind ?? "" });
    setEdit(f);
  };
  async function run(p: PromiseLike<{ error: { message: string } | null }>, done?: string) {
    setBusy(true); setError(null);
    const r = await p;
    setBusy(false);
    if (r.error) { setError(jobsMessage(r.error.message)); return false; }
    if (done) setNote(done);
    onChanged();
    return true;
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const bad = validateField(form);
    if (bad) return setError(bad);
    const supabase = createClient();
    const row = fieldRow(form);
    const ok = edit === "new" || !edit
      ? await run(supabase.from("job_fields").insert({ ...row, org_id: orgId, sort: nextSort() }), "Field added.")
      : await run(supabase.from("job_fields").update(row).eq("id", edit.id), "Field saved.");
    if (ok) setEdit(null);
  }
  async function remove(f: JobField) {
    if (!(await confirm({ title: "Remove this field?", message: `${f.label} will no longer be asked. Jobs already finished keep their answers.`, confirmLabel: "Remove field", destructive: true }))) return;
    await run(createClient().from("job_fields").delete().eq("id", f.id), "Field removed.");
  }
  async function move(f: JobField, dir: -1 | 1) {
    const i = list.findIndex((x) => x.id === f.id), other = list[i + dir];
    if (!other) return;
    const supabase = createClient();
    // two fields can share a sort number, so give both a fresh pair
    const a = Math.min(f.sort, other.sort), b = a + 1;
    const first = dir === -1 ? f : other, second = dir === -1 ? other : f;
    await run(Promise.all([supabase.from("job_fields").update({ sort: a }).eq("id", first.id), supabase.from("job_fields").update({ sort: b }).eq("id", second.id)]).then((rs) => rs.find((r) => r.error) ?? rs[0]));
  }
  async function addSuggested() {
    const base = nextSort();
    await run(createClient().from("job_fields").insert(suggested.map((s, i) => ({ org_id: orgId, kind: null, label: s.label, field_type: s.field_type, options: s.options ?? [], required: s.required ?? false, sort: base + i }))), `${suggested.length} fields added. Change or remove any of them.`);
  }

  if (edit) {
    return (
      <BottomSheet title={edit === "new" ? "New field" : "Change field"} onClose={() => setEdit(null)} testId="fields-sheet">
        <form onSubmit={save} className="space-y-3" data-testid="field-form">
          <Msg error={error} testId="field" />
          <Field id="ff-label" label="Question"><Input id="ff-label" value={form.label} maxLength={80} onChange={(e) => setForm({ ...form, label: e.target.value })} className="h-12" placeholder="Gas pressure (PSI)" autoFocus data-testid="field-label" /></Field>
          <Field id="ff-type" label="Answer type"><Select id="ff-type" value={form.field_type} onChange={(e) => setForm({ ...form, field_type: e.target.value as FieldType })} className="h-12" data-testid="field-type">{FIELD_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</Select></Field>
          {form.field_type === "choice" && <Field id="ff-options" label="Choices, separated by commas"><Input id="ff-options" value={form.options} onChange={(e) => setForm({ ...form, options: e.target.value })} className="h-12" placeholder="Clear, Cloudy, Green" data-testid="field-options" /></Field>}
          {types.length > 1 && <Field id="ff-kind" label="Asked on"><Select id="ff-kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className="h-12" data-testid="field-kind"><option value="">All job types</option>{types.map((t) => <option key={t.id} value={t.id}>{t.label} jobs only</option>)}</Select></Field>}
          <div className="flex items-center justify-between gap-3"><div><b className="text-sm">Must be answered</b><p className="text-[13px] text-muted-foreground">The job cannot be finished without it.</p></div><Switch checked={form.required} onChange={(v) => setForm({ ...form, required: v })} label="Must be answered" testId="field-required" /></div>
          <div className="flex gap-2 pt-1">
            <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => setEdit(null)}>Cancel</Button>
            <Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="field-save">Save</Button>
          </div>
        </form>
      </BottomSheet>
    );
  }
  return (
    <BottomSheet title="Job form" onClose={onClose} testId="fields-sheet" tall>
      <div className="space-y-3" data-testid="fields-list">
        <p className="text-[13px] text-muted-foreground">What your team is asked when they finish a job. They can always add comments and photos of their own.</p>
        <Msg error={error} note={note} testId="fields" />
        {list.map((f, i) => (
          <div key={f.id} className="flex items-center gap-1 rounded-xl border bg-card p-2 pl-3" data-testid="field-row">
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{f.label}</p><p className="truncate text-xs text-muted-foreground">{fieldTypeLabel(f.field_type)}{f.required ? " · Required" : ""} · {appliesTo(f)}</p></div>
            <Button type="button" variant="ghost" size="icon" aria-label={`Move ${f.label} up`} disabled={busy || i === 0} onClick={() => void move(f, -1)}><ArrowUp className="h-4 w-4" /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label={`Move ${f.label} down`} disabled={busy || i === list.length - 1} onClick={() => void move(f, 1)}><ArrowDown className="h-4 w-4" /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label={`Change ${f.label}`} onClick={() => open(f)} data-testid="field-edit"><Pencil className="h-4 w-4" /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${f.label}`} onClick={() => void remove(f)}><Trash2 className="h-4 w-4 text-red-600" /></Button>
          </div>
        ))}
        {list.length === 0 && <p className="rounded-xl bg-muted/50 p-3 text-center text-sm text-muted-foreground" data-testid="fields-empty">No questions yet. Your team will only see a comments box.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="h-11 gap-2" onClick={() => open("new")} data-testid="field-new"><Plus className="h-4 w-4" aria-hidden="true" />Add a question</Button>
          {suggested.length > 0 && <Button type="button" variant="tint" className="h-11 gap-2" disabled={busy} onClick={() => void addSuggested()} data-testid="field-suggest"><Sparkles className="h-4 w-4" aria-hidden="true" />Add suggested for {tradeOf(trade)?.label.toLowerCase() ?? "your work"}</Button>}
        </div>
      </div>
    </BottomSheet>
  );
}
