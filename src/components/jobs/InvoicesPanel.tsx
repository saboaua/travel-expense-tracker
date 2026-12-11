"use client";

import { useMemo, useState } from "react";
import { FileText, Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs } from "@/components/ui/tabs";
import { InvoiceSheet, type InvoiceStart } from "@/components/jobs/InvoiceSheet";
import { DetailsSheet } from "@/components/jobs/DetailsSheet";
import { Pill } from "@/components/jobs/job-ui";
import { shortDate } from "@/lib/holidays/format";
import { STATUS_WORD, invoiceNo, moneyText, type Invoice, type Material } from "@/lib/jobs/invoice";
import type { JobClient } from "@/lib/jobs/jobs";
import type { OrgRow } from "@/lib/leave/use-leave";

type Filter = "unpaid" | "paid" | "void";
const TONE: Record<Invoice["status"], string> = {
  draft: "bg-muted text-muted-foreground", sent: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
  paid: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100", void: "bg-muted text-muted-foreground line-through",
};

/** The invoices of a business: unpaid, paid (receipts) and void, a way to make a new one, and the details printed on every invoice (the owner's). */
export function InvoicesPanel({ org, owner, clients, materials, invoices, start, onStartUsed, onChanged }: {
  org: OrgRow; owner: boolean; clients: JobClient[]; materials: Material[]; invoices: Invoice[]; start: InvoiceStart | null; onStartUsed: () => void; onChanged: (note?: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("unpaid");
  const [open, setOpen] = useState<{ invoice?: Invoice; start?: InvoiceStart } | null>(start ? { start } : null);
  const [details, setDetails] = useState(false);
  const nameOf = (id: string) => clients.find((c) => c.id === id)?.name ?? "Client";
  const shown = useMemo(() => invoices.filter((i) => (filter === "unpaid" ? i.status === "draft" || i.status === "sent" : i.status === filter)), [invoices, filter]);
  const owed = useMemo(() => invoices.filter((i) => i.status === "sent" || i.status === "draft").reduce((s, i) => s + i.total, 0), [invoices]);
  const unpaidCount = invoices.filter((i) => i.status === "sent" || i.status === "draft").length;
  const close = () => { setOpen(null); onStartUsed(); };

  return (
    <div className="space-y-3" data-testid="invoices-panel">
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="h-11 gap-2" disabled={clients.filter((c) => !c.archived).length === 0} onClick={() => setOpen({})} data-testid="inv-new"><Plus className="h-4 w-4" aria-hidden="true" />New invoice</Button>
        {owner && <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => setDetails(true)} data-testid="inv-details"><Settings2 className="h-4 w-4" aria-hidden="true" />Business details</Button>}
      </div>
      {owner && !org.pay_instructions && <p className="rounded-xl bg-muted/50 p-3 text-[13px]" data-testid="inv-nopay">Add how clients pay (bank account, cash) so it prints on every invoice. Tap Business details.</p>}
      {unpaidCount > 0 && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-50" data-testid="inv-owed"><b>{moneyText(owed, org.currency ?? "AWG")}</b> waiting on {unpaidCount} {unpaidCount === 1 ? "invoice" : "invoices"}.</p>}
      <Tabs label="Which invoices" semantics="group" size="sm" fullWidth value={filter} onChange={(v) => setFilter(v as Filter)} testIdPrefix="inv-filter" options={[{ id: "unpaid", label: "Unpaid" }, { id: "paid", label: "Paid" }, { id: "void", label: "Void" }]} />
      <ul className="space-y-2" data-testid="inv-list">
        {shown.map((i) => (
          <li key={i.id}>
            <Button type="button" variant="ghost" onClick={() => setOpen({ invoice: i })} className="flex h-auto w-full min-w-0 items-center justify-start gap-3 whitespace-normal rounded-xl border bg-card px-3 py-2.5 text-left font-normal hover:bg-accent/40 md:h-auto" data-testid="inv-row">
              <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{nameOf(i.client_id)}</b><span className="block text-[13px] text-muted-foreground">No. {invoiceNo(i.number)} · {shortDate(i.issue_date)}{i.status === "paid" && i.paid_on ? ` · paid ${shortDate(i.paid_on)}` : ""}</span></span>
              <span className="text-right"><b className="block text-[15px] tabular-nums">{moneyText(i.total, i.currency)}</b><Pill className={TONE[i.status]}>{STATUS_WORD[i.status]}</Pill></span>
            </Button>
          </li>
        ))}
        {shown.length === 0 && (
          <li><EmptyState icon={FileText} tone="spend" title={filter === "unpaid" ? "Nothing waiting for payment" : filter === "paid" ? "No paid invoices yet" : "No void invoices"} testId="inv-empty">
            {filter === "unpaid" ? "Make an invoice from a job, or tap New invoice." : filter === "paid" ? "When a client pays, mark the invoice paid and it becomes a receipt." : "A void invoice keeps its number but does not count."}
          </EmptyState></li>
        )}
      </ul>
      {open && <InvoiceSheet key={open.invoice?.id ?? "new"} org={org} clients={clients} materials={materials} invoice={open.invoice} start={open.start} onClose={close} onChanged={onChanged} />}
      {details && <DetailsSheet org={org} onClose={() => setDetails(false)} onSaved={() => { setDetails(false); onChanged("Business details saved."); }} />}
    </div>
  );
}
