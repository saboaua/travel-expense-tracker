"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useHousehold } from "@/lib/use-household";

/** A switch that marks a receipt as Household: it then counts in the household's spending. It does not change your own budget unless the cost is split. */
export function Switch({ on, onChange, label, disabled, testId }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} data-testid={testId}
      className={`relative h-[26px] w-11 shrink-0 rounded-full border transition-colors ${on ? "border-primary bg-primary" : "border-border bg-muted"} disabled:opacity-50`}>
      <span className={`absolute top-[2px] h-5 w-5 rounded-full bg-background shadow transition-all ${on ? "left-[21px]" : "left-[3px]"}`} />
    </button>
  );
}

/** Shown only for people in an active household. `value`/`onChange` for a form, or `receiptId` to save straight away on the receipt page. */
export function HouseholdMark({ receiptId, value, onChange }: { receiptId?: string; value?: boolean; onChange?: (v: boolean) => void }) {
  const hh = useHousehold();
  const [saved, setSaved] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = !!hh.data?.household?.active;
  useEffect(() => {
    if (!receiptId || !live) return;
    let on = true;
    void createClient().from("grocery_receipts").select("household").eq("id", receiptId).maybeSingle().then(({ data, error: e }) => { if (on && !e) setSaved((data as { household?: boolean } | null)?.household === true); });
    return () => { on = false; };
  }, [receiptId, live]);
  if (!live) return null;
  const on = receiptId ? saved === true : value === true;
  async function flip(v: boolean) {
    setError(null);
    if (!receiptId) return onChange?.(v);
    const { error: e } = await createClient().from("grocery_receipts").update({ household: v }).eq("id", receiptId);
    if (e) return setError("Could not change this. Try again.");
    setSaved(v);
  }
  return (
    <div className="rounded-xl border bg-card p-3" data-testid="household-mark">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <div className="flex items-start gap-2.5"><Users className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /><div><b className="block text-sm">Household</b><span className="block text-xs text-muted-foreground">Shows in your household spending. Your own budget stays the same unless you share the cost.</span></div></div>
        <Switch on={on} onChange={flip} label="Household receipt" disabled={!!receiptId && saved === null} testId="household-mark-switch" />
      </div>
      {error && <p className="mt-2 text-xs text-red-700 dark:text-red-300" role="alert">{error}</p>}
    </div>
  );
}
