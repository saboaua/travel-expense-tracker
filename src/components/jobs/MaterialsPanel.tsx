"use client";

import { useMemo, useState } from "react";
import { Package, Plus, Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Textarea } from "@/components/ui/input";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { invoiceMessageError, moneyText, num, parseMaterials, round2, type Material } from "@/lib/jobs/invoice";

type Edit = Material | "new" | "import" | null;

/** The materials list: what the business sells, with a price, so an invoice line is one tap. Add one by one, or paste a list from a sheet (or upload a CSV file). */
export function MaterialsPanel({ orgId, currency, materials, onChanged }: { orgId: string; currency: string; materials: Material[]; onChanged: (note?: string) => void }) {
  const [edit, setEdit] = useState<Edit>(null);
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ name: "", unit: "each", price: "" });
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useMemo(() => materials.filter((m) => !m.archived && m.name.toLowerCase().includes(q.trim().toLowerCase())), [materials, q]);
  const parsed = useMemo(() => parseMaterials(paste), [paste]);

  const open = (m: Edit) => { setError(null); if (m && m !== "new" && m !== "import") setForm({ name: m.name, unit: m.unit, price: String(m.price) }); else setForm({ name: "", unit: "each", price: "" }); setPaste(""); setEdit(m); };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const price = num(form.price);
    if (!form.name.trim()) return setError("Enter the name.");
    if (!(price >= 0)) return setError("Enter the price.");
    setBusy(true); setError(null);
    const row = { name: form.name.trim(), unit: form.unit.trim() || "each", price: round2(price) };
    const t = createClient().from("job_materials");
    const r = edit && edit !== "new" && edit !== "import" ? await t.update(row).eq("id", edit.id) : await t.insert({ ...row, org_id: orgId });
    setBusy(false);
    if (r.error) return setError(invoiceMessageError(r.error.message));
    setEdit(null); onChanged();
  }
  async function archive(m: Material) {
    setBusy(true);
    const r = await createClient().from("job_materials").update({ archived: true }).eq("id", m.id);
    setBusy(false);
    if (r.error) return setError(invoiceMessageError(r.error.message));
    setEdit(null); onChanged("Material removed from the list.");
  }
  async function importRows() {
    if (parsed.rows.length === 0) return setError("Nothing to add yet. Paste lines like: Copper pipe, m, 30.");
    setBusy(true); setError(null);
    const r = await createClient().from("job_materials").insert(parsed.rows.slice(0, 500).map((x) => ({ ...x, org_id: orgId })));
    setBusy(false);
    if (r.error) return setError(invoiceMessageError(r.error.message));
    setEdit(null); onChanged(`${Math.min(parsed.rows.length, 500)} materials added.`);
  }
  async function readFile(f: File | undefined) { if (f) setPaste(await f.text()); }

  if (edit === "import") {
    return (
      <BottomSheet title="Add many materials" onClose={() => setEdit(null)} testId="materials-import" tall>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">One material per line: name, unit, price. Copy from a spreadsheet and paste, or upload a CSV file.</p>
          <Msg error={error} testId="materials" />
          <Textarea value={paste} onChange={(e) => setPaste(e.target.value)} className="min-h-40 font-mono text-xs" placeholder={"Copper pipe, m, 30\nSplit 18,000 BTU, each, 1450\nBracket kit, each, 85"} aria-label="Materials to add" data-testid="mat-paste" />
          <Input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => void readFile(e.target.files?.[0])} className="h-12 pt-2.5" aria-label="Upload a CSV file" data-testid="mat-file" />
          {paste.trim() && <p className="text-sm" data-testid="mat-preview"><b>{parsed.rows.length}</b> ready to add{parsed.skipped > 0 ? `, ${parsed.skipped} skipped (no price)` : ""}.</p>}
          <div className="flex gap-2"><Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setEdit(null)}>Back</Button><Button type="button" className="h-11 flex-1" disabled={busy || parsed.rows.length === 0} onClick={() => void importRows()} data-testid="mat-import-go">Add to list</Button></div>
        </div>
      </BottomSheet>
    );
  }
  if (edit) {
    const m = edit === "new" ? null : edit;
    return (
      <BottomSheet title={m ? "Change material" : "Add a material"} onClose={() => setEdit(null)} testId="material-sheet">
        <form onSubmit={save} className="space-y-3" data-testid="material-form">
          <Msg error={error} testId="material" />
          <Field id="mt-name" label="Name"><Input id="mt-name" value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-12" autoFocus data-testid="mt-name" /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field id="mt-unit" label="Unit"><Input id="mt-unit" value={form.unit} maxLength={20} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="h-12" placeholder="each, m, kg" data-testid="mt-unit" /></Field>
            <Field id="mt-price" label={`Price (${currency})`}><Input id="mt-price" inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className="h-12" data-testid="mt-price" /></Field>
          </div>
          <div className="flex gap-2 pt-1">
            {m && <Button type="button" variant="dangerOutline" className="h-11" disabled={busy} onClick={() => void archive(m)} data-testid="mt-remove">Remove</Button>}
            <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setEdit(null)}>Cancel</Button>
            <Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="mt-save">{m ? "Save changes" : "Add material"}</Button>
          </div>
        </form>
      </BottomSheet>
    );
  }
  return (
    <div className="space-y-3" data-testid="materials-panel">
      <Msg error={error} testId="materials" />
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="h-11 gap-2" onClick={() => open("new")} data-testid="mat-new"><Plus className="h-4 w-4" aria-hidden="true" />Add material</Button>
        <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => open("import")} data-testid="mat-many"><Upload className="h-4 w-4" aria-hidden="true" />Add many</Button>
      </div>
      {materials.filter((m) => !m.archived).length > 5 && <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input value={q} onChange={(e) => setQ(e.target.value)} className="h-11 pl-9" placeholder="Search materials" aria-label="Search materials" data-testid="mat-search" /></div>}
      <ul className="space-y-2" data-testid="mat-list">
        {list.map((m) => (
          <li key={m.id}><Button type="button" variant="ghost" onClick={() => open(m)} className="flex h-auto w-full items-center justify-between gap-3 whitespace-normal rounded-xl border bg-card px-3 py-2.5 text-left font-normal hover:bg-accent/40 md:h-auto" data-testid="mat-row"><b className="min-w-0 flex-1 truncate text-[15px]">{m.name}</b><span className="shrink-0 text-sm tabular-nums text-muted-foreground">{moneyText(m.price, currency)} / {m.unit}</span></Button></li>
        ))}
        {list.length === 0 && <li><EmptyState icon={Package} tone="spend" title={q ? "No material matches that" : "Your materials list is empty"} testId="mat-empty">{q ? "Try another word." : "Add what you sell, with a price, and put it on an invoice in one tap."}</EmptyState></li>}
      </ul>
    </div>
  );
}
