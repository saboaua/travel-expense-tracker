/** The month's money, and a client's statement for it. Built from the invoices: an invoice counts when it is sent or paid (drafts and voids do not). Pure functions, unit-tested. */
import { round2, type Invoice } from "@/lib/jobs/invoice";
import { addDaysISO } from "@/lib/utils";

export const monthOf = (date: string) => date.slice(0, 7);
export const monthStart = (ym: string) => `${ym}-01`;
export function monthEnd(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
export function shiftMonth(ym: string, by: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export const monthName = (ym: string) => new Date(`${ym}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

const counts = (i: Pick<Invoice, "status">) => i.status === "sent" || i.status === "paid";
/** Still owed at the end of a day: issued by then, and not paid by then. */
const owedOn = (i: Invoice, day: string) => counts(i) && i.issue_date <= day && !(i.status === "paid" && !!i.paid_on && i.paid_on <= day);

export type ClientMonth = { client_id: string; invoiced: number; collected: number; owed: number; invoices: number };
export type MonthSummary = { currency: string; invoiced: number; collected: number; owed: number; invoices: number; paidCount: number; byClient: ClientMonth[] };

/** One currency's figures for a month: invoiced (issued in the month), collected (paid in the month, whenever issued) and still owed at the month's end. */
export function monthSummary(all: readonly Invoice[], ym: string, currency: string): MonthSummary {
  const a = monthStart(ym), b = monthEnd(ym);
  const mine = all.filter((i) => i.currency === currency);
  const by = new Map<string, ClientMonth>();
  const row = (id: string) => { let r = by.get(id); if (!r) { r = { client_id: id, invoiced: 0, collected: 0, owed: 0, invoices: 0 }; by.set(id, r); } return r; };
  let invoices = 0, paidCount = 0;
  for (const i of mine) {
    if (counts(i) && i.issue_date >= a && i.issue_date <= b) { row(i.client_id).invoiced += i.total; row(i.client_id).invoices++; invoices++; }
    if (i.status === "paid" && i.paid_on && i.paid_on >= a && i.paid_on <= b) { row(i.client_id).collected += i.total; paidCount++; }
    if (owedOn(i, b)) row(i.client_id).owed += i.total;
  }
  const byClient = [...by.values()].map((r) => ({ ...r, invoiced: round2(r.invoiced), collected: round2(r.collected), owed: round2(r.owed) })).sort((x, y) => y.invoiced + y.collected - (x.invoiced + x.collected));
  const sum = (k: "invoiced" | "collected" | "owed") => round2(byClient.reduce((s, r) => s + r[k], 0));
  return { currency, invoiced: sum("invoiced"), collected: sum("collected"), owed: sum("owed"), invoices, paidCount, byClient };
}
/** The currencies with anything in the month (or owed), the organisation's own first. */
export function currenciesIn(all: readonly Invoice[], ym: string, own: string): string[] {
  const b = monthEnd(ym), a = monthStart(ym);
  const set = new Set<string>();
  for (const i of all) if ((counts(i) && i.issue_date >= a && i.issue_date <= b) || (i.status === "paid" && i.paid_on && i.paid_on >= a && i.paid_on <= b) || owedOn(i, b)) set.add(i.currency);
  if (set.size === 0) set.add(own);
  return [...set].sort((x, y) => (x === own ? -1 : y === own ? 1 : x.localeCompare(y)));
}

export type StatementEntry = { date: string; text: string; charge: number; payment: number; balance: number };
export type Statement = { client_id: string; ym: string; currency: string; previous: number; entries: StatementEntry[]; charged: number; paid: number; closing: number };

/** A client's statement for a month, in one currency: what was owed when the month began, each invoice and payment in date order with the running balance, and what is owed at the end. */
export function statementFor(all: readonly Invoice[], clientId: string, ym: string, currency: string, no: (n: number) => string): Statement {
  const a = monthStart(ym), b = monthEnd(ym), before = addDaysISO(a, -1);
  const mine = all.filter((i) => i.client_id === clientId && i.currency === currency && counts(i));
  const previous = round2(mine.filter((i) => owedOn(i, before)).reduce((s, i) => s + i.total, 0));
  type Ev = { date: string; order: number; text: string; charge: number; payment: number };
  const ev: Ev[] = [];
  for (const i of mine) {
    if (i.issue_date >= a && i.issue_date <= b) ev.push({ date: i.issue_date, order: 0, text: `Invoice ${no(i.number)}`, charge: i.total, payment: 0 });
    if (i.status === "paid" && i.paid_on && i.paid_on >= a && i.paid_on <= b) ev.push({ date: i.paid_on, order: 1, text: `Payment, invoice ${no(i.number)}`, charge: 0, payment: i.total });
  }
  ev.sort((x, y) => (x.date + x.order + x.text < y.date + y.order + y.text ? -1 : 1));
  let bal = previous;
  const entries = ev.map((e) => { bal = round2(bal + e.charge - e.payment); return { date: e.date, text: e.text, charge: e.charge, payment: e.payment, balance: bal }; });
  const charged = round2(ev.reduce((s, e) => s + e.charge, 0)), paid = round2(ev.reduce((s, e) => s + e.payment, 0));
  return { client_id: clientId, ym, currency, previous, entries, charged, paid, closing: round2(previous + charged - paid) };
}
