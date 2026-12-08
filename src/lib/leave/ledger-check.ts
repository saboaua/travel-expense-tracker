import type { LedgerKind } from "@/lib/leave/allowance";

/** One line of a person's days for a year, as the database keeps it. */
export type HistoryLine = { id?: string; kind: LedgerKind; days: number; note?: string | null; period?: string | null; created_at?: string | null; ref?: string | null };

export const KIND_LABEL: Record<LedgerKind, string> = {
  allowance: "Yearly days", carry: "Carried in from last year", extra: "Extra days for years in the company", bonus: "Bonus day for no sick leave",
  taken: "Vacation taken", closed: "Company closed", adjust: "Changed by hand", giveback: "Days given back",
};

/**
 * Things that look like too many days, in plain words. The database adds each kind once a year (yearly, extra, carried)
 * or once a half year (bonus), so anything else, or more than was set for the person, is worth a look.
 */
export function ledgerWarnings(lines: readonly HistoryLine[], set: { daysPerYear: number | null; defaultDays: number; extraDays: number; startYear: number }, year: number): string[] {
  const out: string[] = [];
  const of = (k: LedgerKind) => lines.filter((l) => l.kind === k);
  const sum = (k: LedgerKind) => of(k).reduce((n, l) => n + l.days, 0);
  const yearly = set.daysPerYear ?? set.defaultDays;
  if (of("allowance").length > 1) out.push(`Yearly days were added ${of("allowance").length} times.`);
  if (sum("allowance") > yearly) out.push(`Yearly days are ${sum("allowance")}, more than the ${yearly} set for the person.`);
  if (of("extra").length > 1) out.push(`Extra days for years in the company were added ${of("extra").length} times.`);
  if (sum("extra") > set.extraDays) out.push(set.extraDays > 0 ? `Extra days are ${sum("extra")}, more than the ${set.extraDays} set for the person.` : `Extra days of ${sum("extra")} are in the list, but none are set for the person.`);
  if (of("carry").length > 1) out.push(`Carried days were added ${of("carry").length} times.`);
  if (set.startYear >= year && sum("carry") > 0) out.push("Days are carried in, but the person started this year.");
  if (of("bonus").length > 2) out.push(`${of("bonus").length} bonus days for no sick leave in one year: two is the most (one per half year).`);
  const seen = new Set<string>();
  for (const l of of("bonus")) { const p = l.period ?? ""; if (p && seen.has(p)) { out.push(`The bonus for ${p} was added twice.`); break; } seen.add(p); }
  return out;
}

/**
 * Hide requests that were taken and then given back in full (cancelled or retracted): they net to nothing, and the days are back.
 * `hidden` is how many such requests were left out of the list.
 */
export function withoutCancelled<T extends HistoryLine>(lines: readonly T[]): { lines: T[]; hidden: number } {
  const net = new Map<string, number>();
  for (const l of lines) if ((l.kind === "taken" || l.kind === "giveback") && l.ref) net.set(l.ref, (net.get(l.ref) ?? 0) + l.days);
  const gone = new Set([...net].filter(([, n]) => n === 0).map(([r]) => r));
  return { lines: lines.filter((l) => !((l.kind === "taken" || l.kind === "giveback") && l.ref && gone.has(l.ref))), hidden: gone.size };
}
