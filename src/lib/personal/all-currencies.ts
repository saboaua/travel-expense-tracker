import { BASE_CURRENCY, toAwg } from "@/lib/personal/dashboard";
import type { ItemLite, ReceiptLite } from "@/lib/personal/grocery";

/** The choice in the currency picker that adds every receipt together in the local currency */
export const ALL_CURRENCIES = "ALL";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A receipt in local currency, remembering what it was originally paid in */
export type Converted<R> = R & { original: { total: number; currency: string } };

/**
 * Puts every receipt in the local currency (AWG) so a month in several currencies can be read as one number.
 * Lines are scaled with their receipt, so the categories and top items add up to the same total.
 * A receipt in a currency with no known rate is left out and counted in `skipped`, never counted as zero.
 */
export function convertToLocal<R extends ReceiptLite>(receipts: R[], items: ItemLite[], usdRates: Record<string, number>) {
  const out: Converted<R>[] = [];
  const factor = new Map<string, number>();
  let skipped = 0;
  for (const r of receipts) {
    const awg = toAwg(r.total, r.currency, null, usdRates);
    if (awg == null) { skipped++; continue; }
    out.push({ ...r, total: awg, currency: BASE_CURRENCY, original: { total: r.total, currency: r.currency } });
    factor.set(r.id, r.total ? awg / r.total : 1);
  }
  const lines = items.filter((x) => factor.has(x.receipt_id)).map((x) => ({ ...x, line_total: round2(x.line_total * (factor.get(x.receipt_id) as number)) }));
  return { receipts: out, items: lines, skipped };
}
