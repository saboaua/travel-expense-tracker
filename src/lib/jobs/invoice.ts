/** Invoices: money in whole cents so totals never drift, checks, the materials list file, and the messages that go with an invoice. Pure functions, unit-tested. */
export type LineKind = "labor" | "material" | "other";
export type InvoiceStatus = "draft" | "sent" | "paid" | "void";
export type PayMethod = "cash" | "transfer" | "card" | "other";
export const STATUS_WORD: Record<InvoiceStatus, string> = { draft: "Draft", sent: "Unpaid", paid: "Paid", void: "Void" };
export const METHOD_WORD: Record<PayMethod, string> = { cash: "Cash", transfer: "Bank transfer", card: "Card", other: "Other" };

export type InvoiceLine = { id?: string; kind: LineKind; description: string; qty: number; unit_price: number };
export type Invoice = { id: string; org_id: string; number: number; client_id: string; job_id: string | null; issue_date: string; due_date: string | null; currency: string; tax_pct: number; discount: number; notes: string | null; status: InvoiceStatus; total: number; paid_on: string | null; paid_method: PayMethod | null; paid_note: string | null };
export const INVOICE_COLS = "id, org_id, number, client_id, job_id, issue_date, due_date, currency, tax_pct, discount, notes, status, total, paid_on, paid_method, paid_note";
export type Material = { id: string; org_id: string; name: string; unit: string; price: number; archived: boolean };
export const MATERIAL_COLS = "id, org_id, name, unit, price, archived";

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100);
export const round2 = (n: number) => cents(n) / 100;
export const lineAmount = (l: Pick<InvoiceLine, "qty" | "unit_price">) => round2(l.qty * l.unit_price);

/** Subtotal, discount, tax and total. The discount comes off first, then tax is added on what is left (the same sum the database does). */
export function invoiceTotals(lines: readonly Pick<InvoiceLine, "qty" | "unit_price">[], taxPct: number, discount: number) {
  const subtotal = round2(lines.reduce((s, l) => s + lineAmount(l), 0));
  const off = Math.min(Math.max(discount, 0), subtotal);
  const taxable = round2(subtotal - off);
  const tax = round2(taxable * (Math.max(taxPct, 0) / 100));
  return { subtotal, discount: off, taxable, tax, total: round2(taxable + tax) };
}

export const invoiceNo = (n: number) => String(n).padStart(4, "0");
export const moneyText = (n: number, currency: string) => `${currency} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type InvoiceInput = { client_id: string; currency: string; issue_date: string; due_date: string; tax_pct: string; discount: string; lines: { kind: LineKind; description: string; qty: string; unit_price: string }[] };
/** A number typed into a form: comma or dot as the decimal mark, or NaN. */
export const num = (v: string) => (v.trim() === "" ? NaN : Number(v.trim().replace(/\s/g, "").replace(",", ".")));
export function validateInvoice(v: InvoiceInput): string | null {
  if (!v.client_id) return "Choose a client.";
  if (!/^[A-Z]{3}$/.test(v.currency)) return "Choose the currency.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.issue_date)) return "Choose the invoice date.";
  if (v.due_date && v.due_date < v.issue_date) return "The due date cannot be before the invoice date.";
  const used = v.lines.filter((l) => l.description.trim() || l.qty.trim() || l.unit_price.trim());
  if (used.length === 0) return "Add at least one line.";
  for (const [i, l] of used.entries()) {
    if (!l.description.trim()) return `Line ${i + 1} needs a description.`;
    if (!(num(l.qty) > 0)) return `Line ${i + 1} needs a quantity above zero.`;
    if (!(num(l.unit_price) >= 0)) return `Line ${i + 1} needs a price.`;
  }
  const tax = v.tax_pct.trim() === "" ? 0 : num(v.tax_pct);
  if (!(tax >= 0 && tax <= 100)) return "Tax has to be between 0 and 100.";
  const disc = v.discount.trim() === "" ? 0 : num(v.discount);
  if (!(disc >= 0)) return "The discount cannot be negative.";
  return null;
}
/** The lines as the database takes them: empty rows dropped, numbers parsed. */
export const linesPayload = (v: InvoiceInput) => v.lines.filter((l) => l.description.trim() || l.qty.trim() || l.unit_price.trim()).map((l) => ({ kind: l.kind, description: l.description.trim(), qty: num(l.qty), unit_price: num(l.unit_price) }));

/** Materials typed or pasted from a sheet: one per line, "name, unit, price" (tab, comma or semicolon between). A header line and lines without a usable price are skipped. */
export function parseMaterials(text: string): { rows: { name: string; unit: string; price: number }[]; skipped: number } {
  const rows: { name: string; unit: string; price: number }[] = [];
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const delim = raw.includes("\t") ? "\t" : raw.includes(";") ? ";" : ",";
    const parts: string[] = [];
    let cur = "", quoted = false;
    for (const ch of raw) {
      if (ch === '"') quoted = !quoted;
      else if (ch === delim && !quoted) { parts.push(cur); cur = ""; } else cur += ch;
    }
    parts.push(cur);
    const cells = parts.map((c) => c.trim());
    const price = num(cells.length >= 3 ? cells[2] : cells[1] ?? "");
    const name = cells[0];
    if (!name || !(price >= 0)) { skipped++; continue; }
    rows.push({ name: name.slice(0, 120), unit: (cells.length >= 3 ? cells[1] : "") ? cells[1].slice(0, 20) : "each", price: round2(price) });
  }
  // a first row that is a header ("Name, Unit, Price") has no price, so it is counted as skipped; do not count it
  return { rows, skipped: Math.max(0, skipped - (/^name\b/i.test(text.trim()) ? 1 : 0)) };
}

export function invoiceMessage(o: { business: string; clientName: string; number: number; total: number; currency: string; paid: boolean; pay?: string | null; phone?: string | null }): string {
  const first = o.clientName.split(" ")[0];
  if (o.paid) return `Hello ${first}, thank you! Here is your receipt ${invoiceNo(o.number)} from ${o.business} for ${moneyText(o.total, o.currency)}.`;
  return [`Hello ${first}, here is invoice ${invoiceNo(o.number)} from ${o.business} for ${moneyText(o.total, o.currency)}.`, o.pay ? `How to pay: ${o.pay}` : "", "After you pay, send your proof of payment here." + (o.phone ? "" : "")].filter(Boolean).join("\n");
}
export const mailtoLink = (to: string | null | undefined, subject: string, body: string) => `mailto:${to ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

export function invoiceMessageError(raw?: string | null): string {
  if (!raw) return "Something went wrong. Check your connection and try again.";
  if (/plan_feature/.test(raw)) return "Invoices are part of Business Pro.";
  if (/invoice_locked/.test(raw)) return "A paid or void invoice cannot be changed. Undo the payment first.";
  if (/no_lines/.test(raw)) return "Add at least one line.";
  if (/not_allowed|row-level security|permission denied/i.test(raw)) return "Only owners, HR and approvers can work with invoices.";
  if (/invoice_save|invoices|job_materials|schema cache|does not exist/i.test(raw)) return "Invoices are not set up yet. Ask the owner to run supabase/migration_jobs_2.sql.";
  return "Could not save. Check your connection and try again.";
}
