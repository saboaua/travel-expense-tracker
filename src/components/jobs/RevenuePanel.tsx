"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Msg } from "@/components/leave/parts";
import { StatementSheet } from "@/components/jobs/StatementSheet";
import { downloadFile } from "@/lib/jobs/invite";
import { invoiceNo, moneyText, type Invoice } from "@/lib/jobs/invoice";
import type { PdfBusiness } from "@/lib/jobs/invoice-pdf";
import type { JobClient } from "@/lib/jobs/jobs";
import { logoForPdf } from "@/lib/jobs/logo";
import { currenciesIn, monthName, monthOf, monthSummary, shiftMonth, statementFor } from "@/lib/jobs/revenue";
import { buildMonthReportPdf } from "@/lib/jobs/statement-pdf";
import type { OrgRow } from "@/lib/leave/use-leave";
import { cn, todayISO } from "@/lib/utils";

const Figure = ({ label, value, tone }: { label: string; value: string; tone?: "blue" | "green" }) => (
  <div className="min-w-0 px-3 py-3 first:pl-4 last:pr-4"><p className="truncate text-xs font-medium text-muted-foreground">{label}</p><p className={cn("mt-1 truncate text-[17px] font-bold leading-tight tabular-nums", tone === "blue" && "text-primary", tone === "green" && "text-emerald-700 dark:text-emerald-300")}>{value}</p></div>
);

/** The month's money for the owner: invoiced, collected and still owed, by client, a statement for each client, and a report of the month. */
export function RevenuePanel({ org, clients, invoices }: { org: OrgRow; clients: JobClient[]; invoices: Invoice[] }) {
  const own = org.currency ?? "AWG";
  const [ym, setYm] = useState(() => monthOf(todayISO()));
  const [open, setOpen] = useState<{ client: string; currency: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const currencies = useMemo(() => currenciesIn(invoices, ym, own), [invoices, ym, own]);
  const summaries = useMemo(() => currencies.map((c) => monthSummary(invoices, ym, c)), [invoices, ym, currencies]);
  const names = useMemo(() => Object.fromEntries(clients.map((c) => [c.id, c.name])), [clients]);
  const empty = summaries.every((s) => s.invoices === 0 && s.paidCount === 0 && s.owed === 0);
  const business = async (): Promise<PdfBusiness> => ({ name: org.name, logo: await logoForPdf(org.logo), phone: org.contact_phone, email: org.contact_email, address: org.contact_address, pay: org.pay_instructions });

  async function report() {
    setError(null); setNote(null);
    try {
      const bytes = await buildMonthReportPdf({ business: await business(), ym, summaries, names });
      downloadFile(new File([bytes as BlobPart], `revenue-${ym}.pdf`, { type: "application/pdf" }));
      setNote("Report downloaded.");
    } catch { setError("Could not make the report. Try again."); }
  }
  const openClient = open ? clients.find((c) => c.id === open.client) : undefined;

  return (
    <div className="space-y-3" data-testid="revenue-panel">
      <Msg error={error} note={note} testId="revenue" />
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" aria-label="Previous month" onClick={() => setYm(shiftMonth(ym, -1))} data-testid="rev-prev"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
        <p className="min-w-0 flex-1 text-center text-[15px] font-bold" data-testid="rev-month">{monthName(ym)}</p>
        <Button type="button" variant="outline" size="icon" aria-label="Next month" onClick={() => setYm(shiftMonth(ym, 1))} data-testid="rev-next"><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
      </div>
      {empty ? (
        <EmptyState icon={TrendingUp} tone="spend" title={`Nothing in ${monthName(ym)}`} testId="rev-empty">Invoices you send and payments you record show up here.</EmptyState>
      ) : summaries.map((s) => (
        <section key={s.currency} className="space-y-2" data-testid="rev-currency">
          {summaries.length > 1 && <p className="text-sm font-bold">{s.currency}</p>}
          <div className="grid grid-cols-3 divide-x rounded-2xl border bg-card" data-testid="rev-figures">
            <Figure label="Invoiced" value={moneyText(s.invoiced, s.currency)} />
            <Figure label="Collected" value={moneyText(s.collected, s.currency)} tone="green" />
            <Figure label="Still owed" value={moneyText(s.owed, s.currency)} tone={s.owed > 0 ? "blue" : undefined} />
          </div>
          <ul className="space-y-2" data-testid="rev-clients">
            {s.byClient.map((r) => (
              <li key={r.client_id}>
                <Button type="button" variant="ghost" onClick={() => setOpen({ client: r.client_id, currency: s.currency })} className="flex h-auto w-full min-w-0 items-center justify-start gap-3 whitespace-normal rounded-xl border bg-card px-3 py-2.5 text-left font-normal hover:bg-accent/40 md:h-auto" data-testid="rev-client">
                  <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{names[r.client_id] ?? "Client"}</b><span className="block text-[13px] text-muted-foreground">Invoiced {r.invoiced.toFixed(2)} · Collected {r.collected.toFixed(2)}</span></span>
                  <span className="text-right"><b className={cn("block text-[15px] tabular-nums", r.owed > 0 && "text-primary")}>{r.owed.toFixed(2)}</b><span className="text-xs text-muted-foreground">owed</span></span>
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!empty && <Button type="button" variant="outline" className="h-11 w-full gap-2" onClick={() => void report()} data-testid="rev-report"><Download className="h-4 w-4" aria-hidden="true" />Download {monthName(ym)} report</Button>}
      {open && <StatementSheet business={business} client={openClient} statement={statementFor(invoices, open.client, ym, open.currency, invoiceNo)} onClose={() => setOpen(null)} />}
    </div>
  );
}
