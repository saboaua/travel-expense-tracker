/** Yearly allowance for someone who starts part-way through a year: days x (days left in the year / days in the year), to the nearest half day. */
const utc = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };

export function proRate(daysPerYear: number, startISO: string, year: number): number {
  const startYear = Number(startISO.slice(0, 4));
  if (startYear < year) return daysPerYear;
  if (startYear > year) return 0;
  const first = utc(`${year}-01-01`);
  const total = (utc(`${year + 1}-01-01`) - first) / 86_400_000;
  const left = (utc(`${year + 1}-01-01`) - utc(startISO)) / 86_400_000;
  return Math.round((daysPerYear * left / total) * 2) / 2;
}

export type LedgerKind = "allowance" | "carry" | "bonus" | "taken" | "closed" | "adjust" | "giveback" | "extra";
/** One ledger line as the database keeps it: signed, so a taken day is negative and a give-back is positive. */
export type LedgerLine = { kind: LedgerKind; days: number };

/** The balance breakdown for one person and year. `left` is simply the sum of the lines; taken and closed are shown as positive amounts. */
export function balanceOf(lines: readonly LedgerLine[], pending = 0) {
  const sum = (k: LedgerKind) => lines.filter((l) => l.kind === k).reduce((n, l) => n + l.days, 0);
  const given = sum("allowance"), carried = sum("carry"), bonus = sum("bonus"), adjust = sum("adjust"), giveback = sum("giveback"), extra = sum("extra");
  const taken = -sum("taken"), closed = -sum("closed");
  const left = lines.reduce((n, l) => n + l.days, 0);
  return { given, carried, bonus, extra, taken, closed, adjust, giveback, pending, left, available: left - pending };
}
