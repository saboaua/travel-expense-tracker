"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { MAIN_CATEGORIES } from "@/lib/personal/main-categories";
import { cleanTypeInput, TYPE_COLORS, TYPE_ICONS, type ReceiptType } from "@/lib/receipt-types";
import { saveReceiptType } from "@/lib/receipt-types-data";
import { TypeIcon } from "@/components/receipt-types/TypeIcon";
import { Button } from "@/components/ui/button";

/** Name, icon, colour and whether the type gets its own line in the monthly budget. Used in the scan sheet and in Settings. */
export function NewTypeForm({ existing, editing, onSaved, onCancel }: { existing: ReceiptType[]; editing?: ReceiptType | null; onSaved: (id: string, type: ReceiptType) => void; onCancel: () => void }) {
  const [name, setName] = useState(editing?.name ?? "");
  const [icon, setIcon] = useState<string>(editing?.icon ?? "heart");
  const [color, setColor] = useState<string>(editing?.color ?? TYPE_COLORS[0]);
  const [inBudget, setInBudget] = useState(editing ? editing.show_in_budget : true);
  const [main, setMain] = useState(editing?.main ?? "");
  const [limit, setLimit] = useState(editing?.monthly_limit ? String(editing.monthly_limit) : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const res = cleanTypeInput({ name, icon, color, show_in_budget: inBudget, limit }, existing, editing?.id);
    if (!res.ok) return setError(res.error);
    setSaving(true);
    setError(null);
    const row = { ...res.row, main: main || null };
    const out = await saveReceiptType(createClient(), row, editing?.id);
    setSaving(false);
    if (out.error || !out.id) return setError(out.error ?? "Could not save. Try again.");
    onSaved(out.id, { id: out.id, ...row, sort_order: editing?.sort_order ?? existing.length });
  };

  return (
    <div className="space-y-4" data-testid="new-type-form">
      <div className="space-y-1.5">
        <label htmlFor="nt-name" className="text-sm font-medium">Name</label>
        <input id="nt-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Massage, Gym, School…" className="h-11 w-full rounded-lg border bg-background px-3 text-base" />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="nt-main" className="text-sm font-medium">Group under</label>
        <select id="nt-main" data-testid="nt-main" value={main} onChange={(e) => setMain(e.target.value)} className="h-11 w-full rounded-lg border bg-background px-3 text-base">
          <option value="">Other</option>
          {MAIN_CATEGORIES.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">Shows in the month under this main category, and as a choice for receipt lines (Shopping &gt; Tools).</p>
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Icon</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Icon">
          {TYPE_ICONS.map((i) => (
            <Button key={i} type="button" variant="ghost" role="radio" aria-checked={icon === i} aria-label={i} onClick={() => setIcon(i)} className={`h-auto rounded-xl p-0.5 md:h-auto ${icon === i ? "ring-2 ring-primary" : ""}`}><TypeIcon icon={i} color={color} className="h-10 w-10" /></Button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Colour</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
          {TYPE_COLORS.map((c) => (
            <Button key={c} type="button" variant="ghost" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)} className={`h-9 w-9 rounded-full p-0 hover:opacity-90 md:h-9 ${color === c ? "ring-2 ring-primary ring-offset-2" : ""}`} style={{ backgroundColor: c }}>{color === c && <Check className="h-4 w-4 text-white" aria-hidden="true" />}</Button>
          ))}
        </div>
      </div>
      <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border p-3">
        <span><span className="block text-sm font-semibold">Show on my dashboard</span><span className="block text-xs text-muted-foreground">Gets its own line. Off: it is added to Other.</span></span>
        <input type="checkbox" role="switch" data-testid="nt-budget" checked={inBudget} onChange={(e) => setInBudget(e.target.checked)} className="h-6 w-11 shrink-0 accent-primary" />
      </label>
      {inBudget && (
        <div className="space-y-1.5">
          <label htmlFor="nt-limit" className="text-sm font-medium">Monthly limit (optional)</label>
          <input id="nt-limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="No limit" className="h-11 w-full rounded-lg border bg-background px-3 text-base" />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="xl" onClick={onCancel} className="flex-1">Cancel</Button>
        <Button type="button" size="xl" onClick={save} disabled={saving} data-testid="nt-save" className="flex-1">{saving && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}{editing ? "Save" : "Create type"}</Button>
      </div>
    </div>
  );
}
