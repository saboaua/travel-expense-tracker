"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, CheckCircle2, Download, FileText, Mail, MessageCircle, Plus, Share2, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Msg } from "@/components/leave/parts";
import { StatusPill } from "@/components/jobs/job-ui";
import { createClient } from "@/lib/supabase/client";
import { CURRENCIES } from "@/lib/currencies";
import { downloadFile, sharePdf } from "@/lib/jobs/invite";
import { INVOICE_COLS, METHOD_WORD, invoiceMessage, invoiceMessageError, invoiceNo, invoiceTotals, linesPayload, mailtoLink, moneyText, num, validateInvoice, type Invoice, type InvoiceInput, type LineKind, type Material, type PayMethod } from "@/lib/jobs/invoice";
import { buildInvoicePdf } from "@/lib/jobs/invoice-pdf";
import type { JobClient } from "@/lib/jobs/jobs";
import { logoForPdf } from "@/lib/jobs/logo";
import { loadLines } from "@/lib/jobs/use-invoices";
import { whatsappLink } from "@/lib/jobs/jobs";
import type { OrgRow } from "@/lib/leave/use-leave";
import { todayISO } from "@/lib/utils";

type Row = InvoiceInput["lines"][number];
export type InvoiceStart = { client_id?: string; job_id?: string | null; lines?: Row[] };
const emptyRow = (kind: LineKind = "other"): Row => ({ kind, description: "", qty: "1", unit_price: "" });
const METHODS = (Object.keys(METHOD_WORD) as PayMethod[]).map((id) => ({ id, label: METHOD_WORD[id] }));

/**
 * An invoice: the client, the lines (labor, materials from the list, anything else), tax and discount. Saved, it can be sent as a PDF, on WhatsApp or by email,
 * marked paid (it then becomes a receipt), undone, or voided. A paid or void invoice is read only.
 */
export function InvoiceSheet({ org, clients, materials, invoice, start, onClose, onChanged }: {
  org: OrgRow; clients: JobClient[]; materials: Material[]; invoice?: Invoice; start?: InvoiceStart; onClose: () => void; onChanged: (note?: string) => void;
}) {
  const confirm = useConfirm();
  const [inv, setInv] = useState<Invoice | undefined>(invoice);
  const [client, setClient] = useState(invoice?.client_id ?? start?.client_id ?? "");
  const [currency, setCurrency] = useState(invoice?.currency ?? org.currency ?? "AWG");
  const [issue, setIssue] = useState(invoice?.issue_date ?? todayISO());
  const [due, setDue] = useState(invoice?.due_date ?? "");
  const [tax, setTax] = useState(invoice && invoice.tax_pct ? String(invoice.tax_pct) : "");
  const [discount, setDiscount] = useState(invoice && invoice.discount ? String(invoice.discount) : "");
  const [notes, setNotes] = useState(invoice?.notes ?? "");
  const [rows, setRows] = useState<Row[]>(start?.lines?.length ? start.lines : [emptyRow("labor")]);
  const [loaded, setLoaded] = useState(!invoice);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [method, setMethod] = useState<PayMethod>("transfer");
  const [paidOn, setPaidOn] = useState(todayISO());
  const [paidNote, setPaidNote] = useState("");
  const saved = useRef<string>("");
  const locked = inv?.status === "paid" || inv?.status === "void";

  const input = (): InvoiceInput => ({ client_id: client, currency, issue_date: issue, due_date: due, tax_pct: tax, discount, lines: rows });
  const snapshot = () => JSON.stringify(input());
  useEffect(() => {
    if (!invoice) { saved.current = snapshot(); return; }
    let live = true;
    void loadLines(invoice.id).then((ls) => { if (!live) return; setRows(ls.map((l) => ({ kind: l.kind, description: l.description, qty: String(l.qty), unit_price: String(l.unit_price) }))); setLoaded(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice]);
  useEffect(() => { if (loaded && !saved.current) saved.current = snapshot(); });
  const dirty = loaded && saved.current !== "" && saved.current !== snapshot();

  const totals = useMemo(() => invoiceTotals(linesPayload(input()).map((l) => ({ qty: l.qty, unit_price: l.unit_price })), num(tax) || 0, num(discount) || 0), [rows, tax, discount]); // eslint-disable-line react-hooks/exhaustive-deps
  const setRow = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const picked = clients.find((c) => c.id === client);

  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    const bad = validateInvoice(input());
    if (bad) return setError(bad);
    setBusy(true); setError(null); setNote(null);
    const supabase = createClient();
    const r = await supabase.rpc("invoice_save", { p_org: org.id, p_id: inv?.id ?? null, p_client: client, p_job: inv?.job_id ?? start?.job_id ?? null, p_issue: issue, p_due: due || null, p_currency: currency, p_tax: num(tax) || 0, p_discount: num(discount) || 0, p_notes: notes, p_lines: linesPayload(input()) });
    if (r.error || !r.data) { setBusy(false); return setError(invoiceMessageError(r.error?.message)); }
    const row = await supabase.from("invoices").select(INVOICE_COLS).eq("id", r.data as string).single();
    setBusy(false);
    if (row.data) setInv({ ...(row.data as unknown as Invoice), total: Number(row.data.total), tax_pct: Number(row.data.tax_pct), discount: Number(row.data.discount) });
    saved.current = snapshot();
    setNote(inv ? "Invoice saved." : `Invoice ${row.data ? invoiceNo((row.data as { number: number }).number) : ""} saved. You can send it now.`);
    onChanged();
  }

  async function doc(receipt: boolean) {
    const cl = clients.find((c) => c.id === inv!.client_id);
    const lines = await loadLines(inv!.id);
    const bytes = await buildInvoicePdf({ business: { name: org.name, logo: await logoForPdf(org.logo), phone: org.contact_phone, email: org.contact_email, address: org.contact_address, pay: org.pay_instructions }, client: { name: cl?.name ?? "Client", phone: cl?.phone, email: cl?.email, address: cl?.address }, invoice: inv!, lines, receipt });
    return { bytes, name: `${receipt ? "receipt" : "invoice"}-${invoiceNo(inv!.number)}.pdf`, receipt };
  }
  const message = () => invoiceMessage({ business: org.name, clientName: picked?.name ?? "there", number: inv!.number, total: inv!.total, currency: inv!.currency, paid: inv!.status === "paid", pay: org.pay_instructions, phone: org.contact_phone });
  const subject = () => `${inv!.status === "paid" ? "Receipt" : "Invoice"} ${invoiceNo(inv!.number)} from ${org.name}`;

  async function markSent() {
    if (inv?.status !== "draft") return;
    const r = await createClient().rpc("invoice_set_status", { p_id: inv.id, p_status: "sent" });
    if (!r.error) { setInv({ ...inv, status: "sent" }); onChanged(); }
  }
  async function act(kind: "share" | "whatsapp" | "email" | "download") {
    if (!inv) return;
    if (dirty) return setError("Save your changes first, then send.");
    setBusy(true); setError(null); setNote(null);
    try {
      if (kind === "whatsapp") { window.open(whatsappLink(picked?.phone, message()), "_blank", "noopener"); setNote("WhatsApp opened with the message. Attach the PDF with Share or Download."); await markSent(); }
      else if (kind === "email") { window.location.href = mailtoLink(picked?.email, subject(), message()); setNote("Your email app opened with the message. Attach the PDF with Share or Download."); await markSent(); }
      else {
        const d = await doc(inv.status === "paid");
        if (kind === "download") { downloadFile(new File([d.bytes as BlobPart], d.name, { type: "application/pdf" })); setNote("PDF downloaded."); }
        else { const how = await sharePdf(d.bytes, d.name, subject(), message()); if (how === "shared") { setNote("Shared."); await markSent(); } else if (how === "downloaded") { setNote("PDF downloaded. Attach it to your message."); await markSent(); } }
      }
    } catch { setError("Could not make the PDF. Try again."); }
    setBusy(false);
  }
  async function rpc(fn: "invoice_pay" | "invoice_unpay" | "invoice_set_status", args: Record<string, unknown>, after: Partial<Invoice>, done: string) {
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().rpc(fn, args);
    setBusy(false);
    if (r.error) return setError(invoiceMessageError(r.error.message));
    setInv((x) => (x ? { ...x, ...after } : x)); setPaying(false); setNote(done); onChanged();
  }
  const pay = () => rpc("invoice_pay", { p_id: inv!.id, p_on: paidOn, p_method: method, p_note: paidNote }, { status: "paid", paid_on: paidOn, paid_method: method, paid_note: paidNote.trim() || null }, "Marked as paid. You can send the receipt now.");
  const unpay = async () => { if (await confirm({ title: "Undo this payment?", message: `Invoice ${invoiceNo(inv!.number)} goes back to unpaid.`, confirmLabel: "Undo payment" })) await rpc("invoice_unpay", { p_id: inv!.id }, { status: "sent", paid_on: null, paid_method: null, paid_note: null }, "Payment undone."); };
  const voidIt = async () => { if (await confirm({ title: "Void this invoice?", message: "It keeps its number but no longer counts. You cannot undo this.", confirmLabel: "Void invoice", destructive: true })) await rpc("invoice_set_status", { p_id: inv!.id, p_status: "void" }, { status: "void" }, "Invoice voided."); };
  async function remove() {
    if (!inv || !(await confirm({ title: "Delete this draft?", message: `Invoice ${invoiceNo(inv.number)} was never sent.`, confirmLabel: "Delete draft", destructive: true }))) return;
    setBusy(true);
    const r = await createClient().from("invoices").delete().eq("id", inv.id);
    setBusy(false);
    if (r.error) return setError(invoiceMessageError(r.error.message));
    onChanged("Draft deleted."); onClose();
  }

  return (
    <BottomSheet title={inv ? `Invoice ${invoiceNo(inv.number)}` : "New invoice"} onClose={onClose} testId="invoice-sheet" tall>
      <form onSubmit={save} className="space-y-3" data-testid="invoice-form">
        <Msg error={error} note={note} testId="invoice" />
        {inv && (
          <div className="space-y-2 rounded-xl border bg-muted/30 p-3" data-testid="invoice-actions">
            <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2"><StatusPillInv status={inv.status} /><b className="text-sm">{moneyText(inv.total, inv.currency)}</b></span>{inv.status === "paid" && inv.paid_on && <span className="text-xs text-muted-foreground">{inv.paid_on}{inv.paid_method ? ` · ${METHOD_WORD[inv.paid_method]}` : ""}</span>}</div>
            {inv.status !== "void" && (
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" className="h-11 gap-2" disabled={busy} onClick={() => void act("share")} data-testid="inv-share"><Share2 className="h-4 w-4" aria-hidden="true" />{inv.status === "paid" ? "Send receipt" : "Send PDF"}</Button>
                <Button type="button" variant="outline" className="h-11 gap-2" disabled={busy} onClick={() => void act("download")} data-testid="inv-download"><Download className="h-4 w-4" aria-hidden="true" />Download</Button>
                <Button type="button" variant="outline" className="h-11 gap-2" disabled={busy} onClick={() => void act("whatsapp")} data-testid="inv-whatsapp"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</Button>
                <Button type="button" variant="outline" className="h-11 gap-2" disabled={busy} onClick={() => void act("email")} data-testid="inv-email"><Mail className="h-4 w-4" aria-hidden="true" />Email</Button>
              </div>
            )}
            {inv.status !== "void" && inv.status !== "paid" && !paying && <Button type="button" variant="tint" className="h-11 w-full gap-2" disabled={busy || dirty} onClick={() => setPaying(true)} data-testid="inv-markpaid"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Mark as paid</Button>}
            {paying && (
              <div className="space-y-2 rounded-xl border bg-card p-3" data-testid="inv-payform">
                <b className="text-sm">How was it paid?</b>
                <Tabs label="Payment method" semantics="group" size="sm" fullWidth value={method} onChange={(v) => setMethod(v as PayMethod)} options={METHODS} testIdPrefix="inv-method" />
                <div className="grid grid-cols-2 gap-2">
                  <Field id="pay-on" label="Paid on"><Input id="pay-on" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className="h-11" data-testid="inv-paidon" /></Field>
                  <Field id="pay-ref" label="Reference (optional)"><Input id="pay-ref" value={paidNote} maxLength={200} onChange={(e) => setPaidNote(e.target.value)} className="h-11" placeholder="Transfer 8841" data-testid="inv-paidnote" /></Field>
                </div>
                <div className="flex gap-2"><Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setPaying(false)}>Back</Button><Button type="button" className="h-11 flex-1" disabled={busy} onClick={() => void pay()} data-testid="inv-paysave">Mark paid</Button></div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {inv.status === "paid" && <Button type="button" variant="ghost" className="h-10 gap-2" disabled={busy} onClick={() => void unpay()} data-testid="inv-unpay"><Undo2 className="h-4 w-4" aria-hidden="true" />Undo payment</Button>}
              {(inv.status === "draft" || inv.status === "sent") && <Button type="button" variant="ghost" className="h-10 gap-2" disabled={busy} onClick={() => void voidIt()} data-testid="inv-void"><Ban className="h-4 w-4" aria-hidden="true" />Void</Button>}
            </div>
          </div>
        )}

        <Field id="iv-client" label="Client"><Select id="iv-client" value={client} onChange={(e) => setClient(e.target.value)} disabled={locked} className="h-12" data-testid="iv-client"><option value="">Choose a client</option>{clients.filter((c) => !c.archived || c.id === client).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <div className="grid grid-cols-3 gap-2">
          <Field id="iv-issue" label="Date"><Input id="iv-issue" type="date" value={issue} onChange={(e) => setIssue(e.target.value)} disabled={locked} className="h-12 px-2" data-testid="iv-issue" /></Field>
          <Field id="iv-due" label="Due"><Input id="iv-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} disabled={locked} className="h-12 px-2" data-testid="iv-due" /></Field>
          <Field id="iv-cur" label="Currency"><Select id="iv-cur" value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={locked} className="h-12 px-2" data-testid="iv-cur">{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}</Select></Field>
        </div>

        <div className="space-y-2" data-testid="iv-lines">
          <p className="text-xs font-semibold text-muted-foreground">Labor and materials</p>
          {rows.map((r, i) => (
            <div key={i} className="space-y-1.5 rounded-xl border bg-card p-2.5" data-testid="iv-line">
              <Input value={r.description} maxLength={200} onChange={(e) => setRow(i, { description: e.target.value })} disabled={locked} className="h-11" placeholder={r.kind === "labor" ? "Labor, 2 techs" : "Description"} aria-label={`Line ${i + 1} description`} data-testid="iv-desc" />
              <div className="grid grid-cols-[1fr_1fr_auto_auto] items-center gap-2">
                <Input inputMode="decimal" value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} disabled={locked} className="h-11" placeholder={r.kind === "labor" ? "Hours" : "Qty"} aria-label={`Line ${i + 1} quantity`} data-testid="iv-qty" />
                <Input inputMode="decimal" value={r.unit_price} onChange={(e) => setRow(i, { unit_price: e.target.value })} disabled={locked} className="h-11" placeholder={r.kind === "labor" ? "Rate" : "Price"} aria-label={`Line ${i + 1} price`} data-testid="iv-price" />
                <span className="min-w-16 text-right text-sm font-semibold tabular-nums" data-testid="iv-amount">{(((num(r.qty) || 0) * (num(r.unit_price) || 0))).toFixed(2)}</span>
                {!locked && <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} onClick={() => setRows((x) => (x.length > 1 ? x.filter((_, k) => k !== i) : [emptyRow()]))}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>}
              </div>
            </div>
          ))}
          {!locked && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="tint" className="h-10 gap-1.5" onClick={() => setRows((r) => [...r, emptyRow("labor")])} data-testid="iv-add-labor"><Plus className="h-4 w-4" aria-hidden="true" />Labor</Button>
              <Button type="button" variant="tint" className="h-10 gap-1.5" onClick={() => setRows((r) => [...r, emptyRow()])} data-testid="iv-add-line"><Plus className="h-4 w-4" aria-hidden="true" />Other line</Button>
              {materials.length > 0 && (
                <Select aria-label="Add from your materials list" value="" onChange={(e) => { const m = materials.find((x) => x.id === e.target.value); if (m) setRows((r) => [...r.filter((x) => x.description.trim() || x.unit_price.trim()), { kind: "material", description: m.name, qty: "1", unit_price: String(m.price) }]); }} className="h-10 w-auto min-w-44 flex-1" data-testid="iv-add-material">
                  <option value="">Add from materials list…</option>
                  {materials.filter((m) => !m.archived).map((m) => <option key={m.id} value={m.id}>{m.name} · {m.price.toFixed(2)}/{m.unit}</option>)}
                </Select>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Field id="iv-tax" label="Tax % (optional)"><Input id="iv-tax" inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} disabled={locked} className="h-12" data-testid="iv-tax" /></Field>
          <Field id="iv-disc" label="Discount (optional)"><Input id="iv-disc" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} disabled={locked} className="h-12" data-testid="iv-disc" /></Field>
        </div>
        <dl className="space-y-1 rounded-xl bg-muted/40 p-3 text-sm" data-testid="iv-totals">
          <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{moneyText(totals.subtotal, currency)}</dd></div>
          {totals.discount > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd className="tabular-nums">-{moneyText(totals.discount, currency)}</dd></div>}
          {totals.tax > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Tax</dt><dd className="tabular-nums">{moneyText(totals.tax, currency)}</dd></div>}
          <div className="flex justify-between border-t pt-1 text-base font-bold"><dt>Total</dt><dd className="tabular-nums" data-testid="iv-total">{moneyText(totals.total, currency)}</dd></div>
        </dl>
        <Field id="iv-notes" label="Note for the client (optional)"><Textarea id="iv-notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} disabled={locked} placeholder="Warranty: 1 year on parts" data-testid="iv-notes" /></Field>
        <div className="flex gap-2 pt-1">
          {inv?.status === "draft" && <Button type="button" variant="dangerOutline" className="h-11" disabled={busy} onClick={() => void remove()} data-testid="iv-delete">Delete</Button>}
          <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={onClose}>{inv ? "Close" : "Cancel"}</Button>
          {!locked && <Button type="submit" className="h-11 flex-1 gap-2" disabled={busy || (!!inv && !dirty)} data-testid="iv-save"><FileText className="h-4 w-4" aria-hidden="true" />{inv ? "Save changes" : "Save invoice"}</Button>}
        </div>
      </form>
    </BottomSheet>
  );
}

const StatusPillInv = ({ status }: { status: Invoice["status"] }) => <StatusPill status={status === "paid" ? "done" : status === "void" ? "cancelled" : status === "sent" ? "requested" : "scheduled"} label={{ draft: "Draft", sent: "Unpaid", paid: "Paid", void: "Void" }[status]} />;
