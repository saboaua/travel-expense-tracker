"use client";

import { useState } from "react";
import { Download, MessageCircle, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Msg } from "@/components/leave/parts";
import { shortDate } from "@/lib/holidays/format";
import { downloadFile, sharePdf } from "@/lib/jobs/invite";
import { moneyText } from "@/lib/jobs/invoice";
import type { PdfBusiness } from "@/lib/jobs/invoice-pdf";
import { whatsappLink, type JobClient } from "@/lib/jobs/jobs";
import { monthName, type Statement } from "@/lib/jobs/revenue";
import { buildStatementPdf } from "@/lib/jobs/statement-pdf";

/** A client's statement for the month, on screen, with the ways to send it: the PDF through the phone's share sheet, a download, or a WhatsApp message. */
export function StatementSheet({ business, client, statement, onClose }: { business: () => Promise<PdfBusiness>; client: JobClient | undefined; statement: Statement; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const name = client?.name ?? "Client";
  const text = `Hello ${name.split(" ")[0]}, here is your statement for ${monthName(statement.ym)}. ${statement.closing > 0 ? `Amount due: ${moneyText(statement.closing, statement.currency)}.` : "Nothing is due. Thank you!"}`;

  async function pdf() {
    const b = await business();
    const bytes = await buildStatementPdf({ business: b, client: { name, phone: client?.phone, email: client?.email, address: client?.address }, statement });
    return { bytes, file: `statement-${statement.ym}-${name.toLowerCase().replace(/\W+/g, "-")}.pdf` };
  }
  async function go(kind: "share" | "download") {
    setBusy(true); setError(null); setNote(null);
    try {
      const d = await pdf();
      if (kind === "download") { downloadFile(new File([d.bytes as BlobPart], d.file, { type: "application/pdf" })); setNote("PDF downloaded."); }
      else { const how = await sharePdf(d.bytes, d.file, `Statement ${monthName(statement.ym)}`, text); setNote(how === "shared" ? "Shared." : how === "downloaded" ? "PDF downloaded. Attach it to your message." : null); }
    } catch { setError("Could not make the PDF. Try again."); }
    setBusy(false);
  }
  return (
    <BottomSheet title={`Statement · ${monthName(statement.ym)}`} onClose={onClose} testId="statement-sheet" tall>
      <div className="space-y-3">
        <Msg error={error} note={note} testId="statement" />
        <p className="text-sm"><b>{name}</b></p>
        <ul className="divide-y rounded-xl border bg-card text-sm" data-testid="st-entries">
          <li className="flex justify-between gap-3 px-3 py-2"><span className="text-muted-foreground">Balance brought forward</span><b className="tabular-nums">{statement.previous.toFixed(2)}</b></li>
          {statement.entries.map((e, i) => (
            <li key={i} className="flex items-center justify-between gap-3 px-3 py-2"><span className="min-w-0"><span className="block truncate">{e.text}</span><span className="text-xs text-muted-foreground">{shortDate(e.date)}</span></span><span className="text-right tabular-nums"><b className={e.payment ? "text-emerald-700 dark:text-emerald-300" : ""}>{e.payment ? `-${e.payment.toFixed(2)}` : e.charge.toFixed(2)}</b><span className="block text-xs text-muted-foreground">{e.balance.toFixed(2)}</span></span></li>
          ))}
          {statement.entries.length === 0 && <li className="px-3 py-2 text-muted-foreground">No invoices or payments this month.</li>}
        </ul>
        <div className="flex items-center justify-between rounded-xl bg-muted/40 p-3"><span className="font-semibold">{statement.closing > 0 ? "Amount due" : "Balance"}</span><b className="text-lg tabular-nums text-primary" data-testid="st-closing">{moneyText(statement.closing, statement.currency)}</b></div>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" className="h-11 gap-2" disabled={busy} onClick={() => void go("share")} data-testid="st-share"><Share2 className="h-4 w-4" aria-hidden="true" />Send PDF</Button>
          <Button type="button" variant="outline" className="h-11 gap-2" disabled={busy} onClick={() => void go("download")} data-testid="st-download"><Download className="h-4 w-4" aria-hidden="true" />Download</Button>
          <Button type="button" variant="outline" className="col-span-2 h-11 gap-2" onClick={() => window.open(whatsappLink(client?.phone, text), "_blank", "noopener")} data-testid="st-whatsapp"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp message</Button>
        </div>
      </div>
    </BottomSheet>
  );
}
