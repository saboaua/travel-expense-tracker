"use client";

import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Plus, Tag } from "lucide-react";
import { TileButton } from "@/components/ui/TileButton";
import { createClient } from "@/lib/supabase/client";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { HeaderChip, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { Money } from "@/components/ui/money";
import { Alert } from "@/components/ui/alert";
import { useReceiptTypes } from "@/lib/use-receipt-types";
import { saveReceiptType } from "@/lib/receipt-types-data";
import { spentByTypeId } from "@/lib/personal/budget";
import { fetchCurrentPeriod, fetchMonthInputs } from "@/lib/personal/budget-data";
import { fetchBudgets } from "@/lib/personal/budget-data";
import { pickBudget } from "@/lib/personal/budget";
import { todayISO } from "@/lib/utils";
import { TypeIcon } from "@/components/receipt-types/TypeIcon";
import { NewTypeForm } from "@/components/receipt-types/NewTypeForm";
import type { ReceiptType } from "@/lib/receipt-types";

/** Personal > Receipt types: your own kinds of receipt, a switch for each to get its own line in the monthly budget, and what each added this month. */
export function ReceiptTypesManager() {
  const { types, missing, loading, reload } = useReceiptTypes();
  const [form, setForm] = useState<"new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spent, setSpent] = useState<Record<string, number>>({});
  const [cur, setCur] = useState("USD");

  useEffect(() => {
    let alive = true;
    (async () => {
      const sb = createClient();
      const { rule, period } = await fetchCurrentPeriod(sb, todayISO());
      const [{ rows }, inputs] = await Promise.all([fetchBudgets(sb), fetchMonthInputs(sb, period.month, undefined, rule.mode === "payday" ? period : undefined)]);
      const c = pickBudget(rows, period.month)?.currency ?? "AWG";
      if (alive) { setCur(c); setSpent(spentByTypeId(inputs, c)); }
    })().catch(() => {});
    return () => { alive = false; };
  }, [types.length]);

  const sorted = useMemo(() => [...types].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)), [types]);

  const toggle = async (t: ReceiptType) => {
    setError(null);
    const r = await saveReceiptType(createClient(), { name: t.name, icon: t.icon, color: t.color, show_in_budget: !t.show_in_budget, monthly_limit: t.monthly_limit }, t.id);
    if (r.error) setError(r.error); else reload();
  };

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-4 p-4 pb-28 md:p-8`} data-testid="receipt-types">
      <BackLink href="/personal">Personal</BackLink>
      <PageHeader plain icon={<TileButton id="types" icon={Tag} tone="projects" />} title="Other" description="Your own kinds of receipt. Every one counts in your budget. Switch on the ones that should show as their own line on the dashboard; the rest are added up in one line called Other." actions={sorted.length > 0 ? <StatusChip soft>{sorted.length} {sorted.length === 1 ? "type" : "types"}</StatusChip> : undefined} />
      {missing && <Alert>Receipt types are not set up yet. Run supabase/migration_receipt_types.sql in Supabase.</Alert>}
      {error && <Alert>{error}</Alert>}
      {form ? (
        <SetupCard icon={Plus} title="New type" help="Name, icon and colour">
          <NewTypeForm existing={types} onCancel={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />
        </SetupCard>
      ) : (
        <>
          {!loading && !missing && sorted.length === 0 && <SetupCard icon={Tag} title="Your types" help="Nothing here yet"><p className="py-6 text-center text-sm text-muted-foreground">No types yet. Create one for receipts like food, a massage, a clinic or the vet.</p></SetupCard>}
          {sorted.length > 0 && (
            <SetupCard icon={Tag} title="Your types" help="Tap one to see its receipts" end={<HeaderChip>{sorted.length}</HeaderChip>} bodyClassName="divide-y space-y-0 p-0 px-4">
              {sorted.map((t) => (
                <div key={t.id} data-testid={`type-row-${t.id}`} className="flex items-center gap-3 py-3">
                  <Link href={`/personal/types/${t.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <TypeIcon icon={t.icon} color={t.color} className="h-10 w-10" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{t.name}</span>
                      <span className="block text-xs text-muted-foreground"><Money amount={spent[t.id] ?? 0} currency={cur} /> this month</span>
                    </span>
                  </Link>
                  <span className="flex flex-col items-end justify-center gap-0.5 pl-1">
                    <Switch checked={t.show_in_budget} onChange={() => toggle(t)} label={`Show ${t.name} on the dashboard`} />
                    <span className="text-xs text-muted-foreground">On dashboard</span>
                  </span>
                  <Link href={`/personal/types/${t.id}`} aria-label={`Open ${t.name}`} className="flex h-11 w-10 items-center justify-center text-muted-foreground"><ChevronRight className="h-4 w-4" aria-hidden="true" /></Link>
                </div>
              ))}
            </SetupCard>
          )}
          {!missing && <Button type="button" variant="tint" data-testid="add-type" onClick={() => setForm("new")} className="h-14 w-full border-2 border-dashed text-base font-semibold"><Plus className="h-5 w-5" aria-hidden="true" />New type</Button>}
          <p className="px-1 text-xs leading-relaxed text-muted-foreground">Tap a type to see its receipts by month. Edit or delete a type from its page; its receipts go back to Groceries.</p>
        </>
      )}
    </div>
  );
}
