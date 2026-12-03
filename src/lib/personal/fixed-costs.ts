/**
 * Fixed costs: home mortgage, insurance, car loan, car insurance, license plate, credit card and a gambling limit.
 * A payment is set once and added to the month's spending when it is due. Pure functions, so they are unit-tested.
 *
 * - monthly payments count in every month from start to end (no end: for ever)
 * - yearly bills (car insurance, license plate) count only in the month they are due
 * - a credit card is either one amount every month, or the statement total you enter for each month
 * - gambling is not a payment: you enter what you spent, and it is compared with the most you can afford each month
 */
import { convert, round2, type BudgetCurrency } from "@/lib/personal/money";

export const FIXED_KINDS = ["mortgage", "home_insurance", "home_insurance_2", "home_insurance_3", "car_loan", "car_insurance", "car_insurance_2", "car_insurance_3", "license_plate", "license_plate_2", "license_plate_3", "credit_card", "gambling"] as const;
/** A person can keep up to three car insurances and three license plates (one of each per car) */
export const INSURANCE_KINDS = ["car_insurance", "car_insurance_2", "car_insurance_3"] as const satisfies readonly (typeof FIXED_KINDS)[number][];
/** A person can keep up to three home insurances (for example fire and life with the mortgage), each paid monthly */
export const HOME_INSURANCE_KINDS = ["home_insurance", "home_insurance_2", "home_insurance_3"] as const satisfies readonly (typeof FIXED_KINDS)[number][];
export const PLATE_KINDS = ["license_plate", "license_plate_2", "license_plate_3"] as const satisfies readonly (typeof FIXED_KINDS)[number][];
export type FixedKind = (typeof FIXED_KINDS)[number];
export type FixedSchedule = "monthly" | "yearly" | "twice_yearly" | "statement" | "limit";
export type FixedCategory = "loans" | "insurances" | "cards" | "gambling";

export const KIND_LABEL: Record<FixedKind, string> = { mortgage: "Home mortgage", home_insurance: "Home insurance", home_insurance_2: "Home insurance 2", home_insurance_3: "Home insurance 3", car_loan: "Car loan", car_insurance: "Car insurance", car_insurance_2: "Car insurance 2", car_insurance_3: "Car insurance 3", license_plate: "License plate", license_plate_2: "License plate 2", license_plate_3: "License plate 3", credit_card: "Credit card", gambling: "Gambling limit" };
export const CATEGORY_LABEL: Record<FixedCategory, string> = { loans: "Loans", insurances: "Insurances", cards: "Credit card", gambling: "Gambling" };
export const KIND_CATEGORY: Record<FixedKind, FixedCategory> = { mortgage: "loans", car_loan: "loans", home_insurance: "insurances", home_insurance_2: "insurances", home_insurance_3: "insurances", car_insurance: "insurances", car_insurance_2: "insurances", car_insurance_3: "insurances", license_plate: "insurances", license_plate_2: "insurances", license_plate_3: "insurances", credit_card: "cards", gambling: "gambling" };
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type FixedCost = {
  id?: string; kind: FixedKind; schedule: FixedSchedule; amount: number; amount2: number | null; currency: BudgetCurrency;
  label?: string | null; /** the part of the mortgage your partner pays, 1 to 100 (mortgage only) */ partner_pct?: number | null; day: number | null; due_month: number | null; due_month2: number | null; start_month: string | null; end_month: string | null; active: boolean;
};
export type FixedEntry = { id?: string; kind: "card" | "gambling"; on_date: string; amount: number; currency: BudgetCurrency };
export type FixedLine = { kind: FixedKind; category: FixedCategory; amount: number; currency: BudgetCurrency };

/** A plate number or car name as typed: spaces tidied, capitals, at most 16 characters. Empty becomes null. */
export function cleanPlate(v: unknown): string | null {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim().toUpperCase().slice(0, 16).trim() : "";
  return t || null;
}
/** A name for a home insurance as typed (for example Fire or Life): spaces tidied, capitals kept, at most 24 characters. Empty becomes null. */
export function cleanName(v: unknown): string | null {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 24).trim() : "";
  return t || null;
}
export const isHomeInsurance = (k: FixedKind) => (HOME_INSURANCE_KINDS as readonly string[]).includes(k);
export const isPlate = (k: FixedKind) => (PLATE_KINDS as readonly string[]).includes(k);
/** Plates and car insurances can carry a name or plate number */
export const hasLabel = (k: FixedKind) => isPlate(k) || (INSURANCE_KINDS as readonly string[]).includes(k) || (HOME_INSURANCE_KINDS as readonly string[]).includes(k);

/** What to call a cost: a plate with a number is "License plate P-1234", otherwise its plain name. lower: for use inside a sentence. */
export function costName(c: Pick<FixedCost, "kind" | "label"> | undefined, kind?: FixedKind, lower = false): string {
  const k = c?.kind ?? kind;
  if (!k) return "";
  const base = lower ? KIND_LABEL[k].toLowerCase() : KIND_LABEL[k];
  return hasLabel(k) && c?.label ? `${base.replace(/ \d$/, "")} ${c.label}` : base;
}

const isKind = (k: unknown): k is FixedKind => (FIXED_KINDS as readonly string[]).includes(k as string);
const SCHEDULES: FixedSchedule[] = ["monthly", "yearly", "twice_yearly", "statement", "limit"];
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const pctOrNull = (v: unknown) => { const n = Number(v); return v != null && Number.isInteger(n) && n >= 1 && n <= 100 ? n : null; };
const monthOrNull = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null; };
const firstOfMonth = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}/.test(v) ? `${v.slice(0, 7)}-01` : null);

/** A database row as a FixedCost; null when it cannot be read. */
export function readCost(r: Record<string, unknown>): FixedCost | null {
  if (!isKind(r.kind) || !SCHEDULES.includes(r.schedule as FixedSchedule)) return null;
  return {
    id: typeof r.id === "string" ? r.id : undefined, kind: r.kind, schedule: r.schedule as FixedSchedule,
    amount: round2(num(r.amount)), amount2: r.amount2 == null ? null : round2(num(r.amount2)), currency: r.currency === "USD" ? "USD" : "AWG",
    partner_pct: r.kind === "mortgage" ? pctOrNull(r.partner_pct) : null,
    label: isHomeInsurance(r.kind) ? cleanName(r.label) : hasLabel(r.kind) ? cleanPlate(r.label) : null,
    day: r.day == null ? null : Math.min(28, Math.max(1, Math.round(num(r.day)))), due_month: monthOrNull(r.due_month), due_month2: monthOrNull(r.due_month2),
    start_month: firstOfMonth(r.start_month), end_month: firstOfMonth(r.end_month), active: r.active !== false,
  };
}

export const readEntry = (r: Record<string, unknown>): FixedEntry | null =>
  (r.kind === "card" || r.kind === "gambling") && typeof r.on_date === "string" && num(r.amount) > 0
    ? { id: typeof r.id === "string" ? r.id : undefined, kind: r.kind, on_date: r.on_date.slice(0, 10), amount: round2(num(r.amount)), currency: r.currency === "USD" ? "USD" : "AWG" }
    : null;

const monthKey = (iso: string) => `${iso.slice(0, 7)}-01`;

/** Is this month inside the cost's start and end? */
export function inRange(c: Pick<FixedCost, "start_month" | "end_month">, month: string): boolean {
  const m = monthKey(month);
  if (c.start_month && m < c.start_month) return false;
  if (c.end_month && m > c.end_month) return false;
  return true;
}

/** A monthly payment: the mortgage is the loan payment plus the interest the bank takes each month (kept in amount2). */
export function monthlyAmount(c: Pick<FixedCost, "kind" | "schedule" | "amount" | "amount2">): number {
  return c.kind === "mortgage" && c.schedule === "monthly" ? round2(c.amount + (c.amount2 ?? 0)) : c.amount;
}

/** Your part of a payment: the mortgage minus the percent your partner pays. */
export function ownShare(c: Pick<FixedCost, "kind" | "partner_pct">, amount: number): number {
  return c.kind === "mortgage" && c.partner_pct ? round2(amount * (100 - c.partner_pct) / 100) : amount;
}
/** The lines a partner's share adds to this person's month (from household_mortgage_share): their part of the other mortgage, under Loans. */
export function shareLines(rows: unknown): FixedLine[] {
  if (!Array.isArray(rows)) return [];
  return (rows as { currency?: unknown; amount?: unknown }[])
    .filter((x) => (x.currency === "AWG" || x.currency === "USD") && Number.isFinite(Number(x.amount)) && Number(x.amount) > 0)
    .map((x) => ({ kind: "mortgage" as const, category: "loans" as const, amount: round2(Number(x.amount)), currency: x.currency as BudgetCurrency }));
}

/** What falls due in a month (month = YYYY-MM-01). Statement and gambling amounts come from entries, not from here. */
export function dueAmount(c: FixedCost, month: string): number {
  if (!c.active || !inRange(c, month)) return 0;
  const m = Number(month.slice(5, 7));
  if (c.schedule === "monthly") return monthlyAmount(c);
  if (c.schedule === "yearly") return m === c.due_month ? c.amount : 0;
  if (c.schedule === "twice_yearly") return (m === c.due_month ? c.amount : 0) + (m === c.due_month2 ? c.amount2 ?? c.amount : 0);
  return 0;
}

/** Everything that adds to the month's spending, one line per cost (gambling and statements from the entries of that month). */
export function monthLines(costs: FixedCost[], entries: FixedEntry[], month: string, range?: { start: string; end: string }): FixedLine[] {
  const out: FixedLine[] = [];
  const m = monthKey(month);
  // card and gambling entries count by their date: the calendar month, or the budget period when it starts on payday
  const inside = (d: string) => (range ? d >= range.start && d <= range.end : monthKey(d) === m);
  const sum = (kind: FixedEntry["kind"], cur: BudgetCurrency) => round2(entries.filter((e) => e.kind === kind && inside(e.on_date) && e.currency === cur).reduce((t, e) => t + e.amount, 0));
  for (const c of costs) {
    if (!c.active) continue;
    // the credit card is not spending here: each purchase counts when it is charged to the card, and paying the card is a transfer
    if (c.kind === "credit_card") continue;
    if (c.schedule === "statement" || c.schedule === "limit") {
      const kind = c.schedule === "statement" ? "card" : "gambling";
      for (const cur of ["AWG", "USD"] as const) { const a = sum(kind, cur); if (a > 0) out.push({ kind: c.kind, category: KIND_CATEGORY[c.kind], amount: a, currency: cur }); }
      continue;
    }
    const a = ownShare(c, dueAmount(c, month));
    if (a > 0) out.push({ kind: c.kind, category: KIND_CATEGORY[c.kind], amount: a, currency: c.currency });
  }
  // gambling spent without a limit set still counts
  if (!costs.some((c) => c.kind === "gambling")) for (const cur of ["AWG", "USD"] as const) { const a = sum("gambling", cur); if (a > 0) out.push({ kind: "gambling", category: "gambling", amount: a, currency: cur }); }
  return out;
}

/** Totals per category in the budget's currency */
export function totalsByCategory(lines: FixedLine[], currency: BudgetCurrency): Record<FixedCategory, number> {
  const out: Record<FixedCategory, number> = { loans: 0, insurances: 0, cards: 0, gambling: 0 };
  for (const l of lines) { const v = convert(l.amount, l.currency, currency); if (v != null) out[l.category] += v; }
  for (const k of Object.keys(out) as FixedCategory[]) out[k] = round2(out[k]);
  return out;
}

/** Which categories the person has set up (so their rows show even in a month with nothing due) */
export const configuredCategories = (costs: FixedCost[]): FixedCategory[] => [...new Set(costs.filter((c) => c.active).map((c) => KIND_CATEGORY[c.kind]))];

/** Gambling against the most you can afford each month */
export type GamblingState = "ok" | "near" | "over" | "none";
export function gamblingState(spent: number, limit: number | null): GamblingState {
  if (!limit || limit <= 0) return "none";
  if (spent > limit) return "over";
  return spent >= limit * 0.8 ? "near" : "ok";
}

const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7)));

/** Monthly payments still to come, this month included, and what they add up to. Null when there is no end date. */
export function paymentsLeft(c: FixedCost, today: string): { count: number; total: number } | null {
  if (c.schedule !== "monthly" || !c.end_month) return null;
  const from = c.start_month && monthKey(today) < c.start_month ? c.start_month : monthKey(today);
  const count = Math.max(0, monthsBetween(from, c.end_month) + 1);
  return { count, total: round2(count * c.amount) };
}

/** The next yearly payment (car insurance, license plate) from today. */
export function nextYearly(c: FixedCost, today: string): { date: string; amount: number } | null {
  if (!c.active || (c.schedule !== "yearly" && c.schedule !== "twice_yearly")) return null;
  const y = Number(today.slice(0, 4));
  const options: { date: string; amount: number }[] = [];
  const pad = (n: number) => String(n).padStart(2, "0");
  for (const [m, a] of [[c.due_month, c.amount], [c.due_month2, c.amount2 ?? c.amount]] as [number | null, number][]) {
    if (!m || (c.schedule === "yearly" && m !== c.due_month)) continue;
    for (const yy of [y, y + 1]) {
      const date = `${yy}-${pad(m)}-${pad(c.day ?? 1)}`;
      if (date >= today && inRange(c, `${yy}-${pad(m)}-01`)) options.push({ date, amount: a });
    }
  }
  return options.sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

/** "Mar 2041" */
export const monthLabel = (m: string | null) => (m ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : "");

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/** A yearly bill within 30 days: step 30 while it is more than 7 days away, step 7 in the last 7 days (each step is alerted once). */
export function yearlyAlert(c: FixedCost, today: string): { step: 7 | 30; days: number; date: string } | null {
  const next = nextYearly(c, today);
  if (!next) return null;
  const days = daysBetween(today, next.date);
  if (days >= 0 && days <= 7) return { step: 7, days, date: next.date };
  if (days > 7 && days <= 30) return { step: 30, days, date: next.date };
  return null;
}

/** Does a monthly payment fall on this date? (its day of the month, inside its start and end) */
export function paymentFallsOn(c: FixedCost, date: string): boolean {
  return c.schedule === "monthly" && dueAmount(c, `${date.slice(0, 7)}-01`) > 0 && (c.day ?? 1) === Number(date.slice(8, 10));
}
