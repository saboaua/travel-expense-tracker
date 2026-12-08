/** The bar on Overview: how the year's days were used, as shares of everything you had (days this year, carried in, bonus, years of service, minus nothing). */
export function balanceShares(b: { left: number; taken: number; closed: number; pending: number }) {
  const pool = Math.max(0, b.left + b.taken + b.closed);
  const pct = (n: number) => (pool > 0 ? Math.max(0, Math.min(100, (n / pool) * 100)) : 0);
  const taken = pct(b.taken), closed = pct(b.closed);
  const pending = Math.min(pct(b.pending), Math.max(0, 100 - taken - closed));
  return { pool, taken, pending, closed };
}
