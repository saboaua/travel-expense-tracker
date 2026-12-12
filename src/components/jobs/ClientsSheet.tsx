"use client";

import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Mail, MapPin, Phone, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Input } from "@/components/ui/input";
import { AssetsSection } from "@/components/jobs/AssetsSection";
import type { JobAsset } from "@/lib/jobs/assets";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { clientRoom, clientRow, jobsMessage, validateClient, type ClientInput, type JobClient } from "@/lib/jobs/jobs";
import { FREE_CLIENTS } from "@/lib/leave/plan";

const blank: ClientInput = { name: "", phone: "", email: "", address: "", notes: "" };

/** The clients of a business: search them, add one, change one, or archive one you no longer need (archived clients keep their jobs and free a place on the free plan). */
export function ClientsSheet({ orgId, clients, unlimited, trade, assets, onClose, onChanged, onAssetsChanged }: { orgId: string; clients: JobClient[]; unlimited: boolean; trade: string | null; assets: JobAsset[]; onClose: () => void; onChanged: () => void; onAssetsChanged: () => void }) {
  const [edit, setEdit] = useState<JobClient | "new" | null>(null);
  const [q, setQ] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [form, setForm] = useState<ClientInput>(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = clients.filter((c) => !c.archived).length;
  const room = clientRoom(active, unlimited);
  const list = useMemo(() => clients.filter((c) => (showArchived ? c.archived : !c.archived) && `${c.name} ${c.phone ?? ""} ${c.address ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())), [clients, q, showArchived]);
  const set = (k: keyof ClientInput) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const open = (c: JobClient | "new") => { setError(null); setForm(c === "new" ? blank : { name: c.name, phone: c.phone ?? "", email: c.email ?? "", address: c.address ?? "", notes: c.notes ?? "" }); setEdit(c); };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const bad = validateClient(form);
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const t = createClient().from("job_clients");
    const r = edit === "new" ? await t.insert({ ...clientRow(form), org_id: orgId }) : await t.update(clientRow(form)).eq("id", (edit as JobClient).id);
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    setEdit(null); onChanged();
  }
  async function archive(c: JobClient, archived: boolean) {
    setBusy(true); setError(null);
    const r = await createClient().from("job_clients").update({ archived }).eq("id", c.id);
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    setEdit(null); onChanged();
  }

  if (edit) {
    const c = edit === "new" ? null : edit;
    return (
      <BottomSheet title={c ? "Change client" : "Add a client"} onClose={() => setEdit(null)} testId="client-sheet" tall>
        <form onSubmit={save} className="space-y-3" data-testid="client-form">
          <Msg error={error} testId="client" />
          <Field id="cl-name" label="Name"><Input id="cl-name" value={form.name} maxLength={120} onChange={set("name")} className="h-12" autoFocus data-testid="cl-name" /></Field>
          <Field id="cl-phone" label="Phone or WhatsApp"><Input id="cl-phone" type="tel" value={form.phone} maxLength={40} onChange={set("phone")} className="h-12" placeholder="+297 555 0101" data-testid="cl-phone" /></Field>
          <Field id="cl-email" label="Email (optional)"><Input id="cl-email" type="email" value={form.email} maxLength={160} onChange={set("email")} className="h-12" data-testid="cl-email" /></Field>
          <Field id="cl-address" label="Address"><Input id="cl-address" value={form.address} maxLength={200} onChange={set("address")} className="h-12" data-testid="cl-address" /></Field>
          <Field id="cl-notes" label="Note (optional)"><Input id="cl-notes" value={form.notes} maxLength={500} onChange={set("notes")} className="h-12" placeholder="Gate code, dog in the yard" data-testid="cl-notes" /></Field>
          {c && <AssetsSection orgId={orgId} clientId={c.id} trade={trade} assets={assets} onChanged={onAssetsChanged} />}
          <div className="flex gap-2 pt-1">
            {c && <Button type="button" variant="outline" className="h-11 gap-2" disabled={busy} onClick={() => void archive(c, !c.archived)} data-testid="cl-archive">{c.archived ? <ArchiveRestore className="h-4 w-4" aria-hidden="true" /> : <Archive className="h-4 w-4" aria-hidden="true" />}{c.archived ? "Bring back" : "Archive"}</Button>}
            <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => setEdit(null)}>Back</Button>
            <Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="cl-save">{c ? "Save changes" : "Add client"}</Button>
          </div>
        </form>
      </BottomSheet>
    );
  }
  return (
    <BottomSheet title="Clients" onClose={onClose} testId="clients-sheet" tall>
      <div className="space-y-3">
        <Msg error={error} testId="clients" />
        <p className="text-sm text-muted-foreground" data-testid="clients-room">{unlimited ? `${active} ${active === 1 ? "client" : "clients"}. No limit on your plan.` : `${active} of ${FREE_CLIENTS} clients on the free plan.${room.full ? " Archive one or upgrade to Business Pro to add more." : ""}`}</p>
        <div className="flex gap-2">
          <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input value={q} onChange={(e) => setQ(e.target.value)} className="h-11 pl-9" placeholder="Search clients" aria-label="Search clients" data-testid="clients-search" /></div>
          <Button type="button" className="h-11 gap-2" disabled={room.full} onClick={() => open("new")} data-testid="clients-add"><Plus className="h-4 w-4" aria-hidden="true" />Add</Button>
        </div>
        <ul className="space-y-2" data-testid="clients-list">
          {list.map((c) => (
            <li key={c.id}>
              <Button type="button" variant="ghost" onClick={() => open(c)} className="h-auto w-full min-w-0 flex-col items-start gap-0.5 whitespace-normal rounded-xl border bg-card px-3 py-2.5 text-left font-normal hover:bg-accent/40 md:h-auto" data-testid="client-row">
                <b className="text-[15px]">{c.name}</b>
                {c.phone && <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Phone className="h-3.5 w-3.5" aria-hidden="true" />{c.phone}</span>}
                {c.email && <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Mail className="h-3.5 w-3.5" aria-hidden="true" />{c.email}</span>}
                {c.address && <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{c.address}</span>}
              </Button>
            </li>
          ))}
          {list.length === 0 && <li className="rounded-xl bg-muted/50 p-3 text-center text-sm text-muted-foreground" data-testid="clients-empty">{q ? "No client matches that." : showArchived ? "No archived clients." : "No clients yet. Add the first one."}</li>}
        </ul>
        {clients.some((c) => c.archived) && <Button type="button" variant="ghost" className="h-11 w-full" onClick={() => setShowArchived((v) => !v)} data-testid="clients-archived">{showArchived ? "Show current clients" : "Show archived clients"}</Button>}
      </div>
    </BottomSheet>
  );
}
