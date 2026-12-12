"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { assetKindOf, assetRow, blankAsset, specLine, validateAsset, type AssetInput, type JobAsset } from "@/lib/jobs/assets";
import { jobsMessage } from "@/lib/jobs/jobs";

/** The things serviced for one client (pools, AC units, tanks, homes) with how to get in. Shown inside the client's page. */
export function AssetsSection({ orgId, clientId, trade, assets, onChanged }: { orgId: string; clientId: string; trade: string | null | undefined; assets: JobAsset[]; onChanged: () => void }) {
  const kind = assetKindOf(trade);
  const mine = assets.filter((a) => a.client_id === clientId);
  const [edit, setEdit] = useState<JobAsset | "new" | null>(null);
  const [form, setForm] = useState<AssetInput>(blankAsset());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = (a: JobAsset | "new") => { setError(null); setForm(a === "new" ? blankAsset() : { label: a.label, specs: { ...a.specs }, access: a.access ?? "", address: a.address ?? "" }); setEdit(a); };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const bad = validateAsset(form, trade);
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const t = createClient().from("job_assets");
    const row = assetRow(form, trade);
    const r = edit === "new" ? await t.insert({ ...row, org_id: orgId, client_id: clientId }) : await t.update(row).eq("id", (edit as JobAsset).id);
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    setEdit(null); onChanged();
  }
  async function archive(a: JobAsset) {
    setBusy(true); setError(null);
    const r = await createClient().from("job_assets").update({ archived: !a.archived }).eq("id", a.id);
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    setEdit(null); onChanged();
  }

  return (
    <div className="space-y-2 rounded-xl border p-3" data-testid="assets-section">
      <div className="flex items-center gap-2"><b className="flex-1 text-sm">{kind.plural}</b><Button type="button" variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => open("new")} data-testid="asset-add"><Plus className="h-4 w-4" aria-hidden="true" />Add {kind.noun.toLowerCase()}</Button></div>
      {mine.filter((a) => !a.archived).length === 0 && <p className="text-[13px] text-muted-foreground" data-testid="assets-empty">None yet. Add what you service for this client, with how to get in.</p>}
      <ul className="space-y-1.5">
        {mine.filter((a) => !a.archived).map((a) => (
          <li key={a.id}><Button type="button" variant="ghost" onClick={() => open(a)} className="h-auto w-full flex-col items-start gap-0.5 whitespace-normal rounded-lg bg-muted/40 px-3 py-2 text-left font-normal md:h-auto" data-testid="asset-row">
            <b className="text-sm">{a.label}</b>
            {specLine(a, trade) && <span className="text-[13px] text-muted-foreground">{specLine(a, trade)}</span>}
            {a.access && <span className="text-[13px]">Access: {a.access}</span>}
          </Button></li>
        ))}
      </ul>
      {edit && (
        <BottomSheet title={edit === "new" ? `Add ${kind.noun.toLowerCase()}` : `Change ${kind.noun.toLowerCase()}`} onClose={() => setEdit(null)} testId="asset-sheet" tall>
          <form onSubmit={save} className="space-y-3" data-testid="asset-form">
            <Msg error={error} testId="asset" />
            <Field id="as-label" label="Name"><Input id="as-label" value={form.label} maxLength={80} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} className="h-12" autoFocus placeholder={kind.noun === "Pool" ? "Main pool" : kind.noun} data-testid="as-label" /></Field>
            {kind.specs.map((s) => (
              <Field key={s.key} id={`as-${s.key}`} label={s.label}>
                {s.type === "choice"
                  ? <Select id={`as-${s.key}`} value={form.specs[s.key] ?? ""} onChange={(e) => setForm((f) => ({ ...f, specs: { ...f.specs, [s.key]: e.target.value } }))} className="h-12"><option value="">Not set</option>{s.options!.map((o) => <option key={o} value={o}>{o}</option>)}</Select>
                  : <Input id={`as-${s.key}`} value={form.specs[s.key] ?? ""} inputMode={s.type === "number" ? "decimal" : undefined} maxLength={120} onChange={(e) => setForm((f) => ({ ...f, specs: { ...f.specs, [s.key]: e.target.value } }))} className="h-12" data-testid={`as-${s.key}`} />}
              </Field>
            ))}
            <Field id="as-access" label="How to get in"><Input id="as-access" value={form.access} maxLength={500} onChange={(e) => setForm((f) => ({ ...f, access: e.target.value }))} className="h-12" placeholder="Gate code 4821, dog in the yard" data-testid="as-access" /></Field>
            <Field id="as-address" label="Address if different from the client's"><Input id="as-address" value={form.address} maxLength={200} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} className="h-12" data-testid="as-address" /></Field>
            <div className="flex gap-2 pt-1">
              {edit !== "new" && <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => void archive(edit)} data-testid="as-archive">Archive</Button>}
              <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => setEdit(null)}>Back</Button>
              <Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="as-save">Save</Button>
            </div>
          </form>
        </BottomSheet>
      )}
    </div>
  );
}
