/**
 * Community receipts, the rules and the worker loop. People upload receipts they already have; a scheduled batch (overnight, every few
 * days) reads them; an admin reviews the prices; approved prices go to the community and the photo is deleted. This file holds the pure
 * parts (when a run is due, what a receipt read turns into, which photos are too old) and the loop of one worker step, written against a
 * small store and reader so it is unit-tested without a database or the AI.
 */
import type { GroceryScan } from "@/lib/ocr-ai";
import { parsePrices } from "@/lib/personal/price-import";
import type { SharedRow } from "@/lib/personal/community";

import { MAX_ATTEMPTS, isRunDue, type BatchSettings } from "@/lib/receipt-schedule";
export * from "@/lib/receipt-schedule";
/** The most prices kept from one receipt. */
export const MAX_RECEIPT_ROWS = 150;

export type ReceiptRow = { product: string; price: number; unit: string | null };
export type ReceiptRead = { store: string | null; currency: string; rows: ReceiptRow[] };
const WEIGHT_UNITS = new Set(["kg", "lb", "g"]);

/**
 * What a receipt read keeps for the community: the shop, and for each line the name and the price of ONE item (or one kg or lb). Nothing
 * else of the receipt is kept: no total, date, payment or loyalty details. `fallbackCurrency` is used when the receipt shows only "$".
 */
export function readFromScan(scan: Pick<GroceryScan, "store" | "currency" | "bareDollar" | "items">, fallbackCurrency: string): ReceiptRead {
  const cur = scan.currency && !scan.bareDollar && /^[A-Za-z]{3}$/.test(scan.currency) ? scan.currency.toUpperCase() : fallbackCurrency;
  const rows: ReceiptRow[] = [];
  for (const i of scan.items ?? []) {
    const name = String(i?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    const qty = Number(i?.quantity) > 0 ? Number(i.quantity) : 1;
    const each = Number(i?.unit_price) > 0 ? Number(i.unit_price) : Number(i?.line_total) > 0 ? Number(i.line_total) / qty : 0;
    const price = Math.round(each * 100) / 100;
    if (name.length < 2 || !(price > 0) || price >= 100000) continue;
    const unit = typeof i?.unit === "string" && WEIGHT_UNITS.has(i.unit.toLowerCase()) ? i.unit.toLowerCase() : null;
    rows.push({ product: name, price, unit });
    if (rows.length >= MAX_RECEIPT_ROWS) break;
  }
  const store = String(scan.store ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  return { store: store || null, currency: cur, rows };
}

/** The same rows the admin's Excel import produces (same store and product keys), so approved prices land on the same products. */
export function toImportRows(read: { store: string | null; currency: string; rows: ReceiptRow[] }, country: string | null): { rows: SharedRow[]; skipped: number } {
  if (!read.store) return { rows: [], skipped: read.rows.length };
  const parsed = parsePrices(["Store", "Product", "Price", "Currency", "Unit"], read.rows.map((r) => [read.store, r.product, r.price, read.currency, r.unit]));
  if ("error" in parsed) return { rows: [], skipped: read.rows.length };
  if (country) for (const r of parsed.rows) r.country = country;
  return { rows: parsed.rows, skipped: read.rows.length - parsed.rows.length };
}

/* ---------------- the worker loop ---------------- */

export type Upload = { id: string; user_id: string; path: string | null; attempts: number };
export type RunInfo = { id: string };
export type RunCounts = { read: number; failed: number; prices: number };

export interface BatchStore {
  settings(): Promise<BatchSettings>;
  pendingCount(): Promise<number>;
  currentRun(): Promise<RunInfo | null>;
  startRun(trigger: "manual" | "schedule"): Promise<RunInfo>;
  clearRequested(): Promise<void>;
  lock(runId: string, seconds: number): Promise<boolean>;
  recoverStuck(): Promise<void>;
  claim(runId: string): Promise<Upload | null>;
  saveRead(id: string, read: ReceiptRead & { country: string | null }): Promise<void>;
  saveFailure(id: string, error: string, final: boolean): Promise<void>;
  runCounts(runId: string): Promise<RunCounts>;
  finishRun(runId: string, counts: RunCounts): Promise<void>;
  expired(keepDays: number, now: Date, limit: number): Promise<{ id: string; path: string | null }[]>;
  markExpired(ids: string[]): Promise<void>;
}
export interface BatchDeps {
  read(upload: Upload): Promise<ReceiptRead & { country: string | null }>;
  removePhoto(path: string): Promise<void>;
  now(): Date;
  sleep(ms: number): Promise<void>;
}
export type TickResult = { action: "idle" | "started" | "worked" | "finished" | "locked" | "paused"; more: boolean; read: number; failed: number; swept: number };

/**
 * One step of the batch worker. Deletes photos that are too old, starts a run when one is due, then reads receipts one at a time (paced,
 * with a time budget) and says whether more is waiting, so the caller can continue straight away. Safe to call twice at once: a run is held
 * by one caller at a time. A receipt that cannot be read goes back to the queue for the next run, and after 3 tries is set aside.
 */
export async function batchTick(store: BatchStore, deps: BatchDeps, opts: { budgetMs?: number; paceMs?: number; maxAttempts?: number } = {}): Promise<TickResult> {
  const budget = opts.budgetMs ?? 45000, pace = opts.paceMs ?? 1500, maxAttempts = opts.maxAttempts ?? MAX_ATTEMPTS;
  const out: TickResult = { action: "idle", more: false, read: 0, failed: 0, swept: 0 };
  const settings = await store.settings();

  // photos kept too long go first, whatever else happens
  const old = await store.expired(settings.keep_days, deps.now(), 50);
  for (const o of old) if (o.path) await deps.removePhoto(o.path).catch(() => {});
  if (old.length) await store.markExpired(old.map((o) => o.id));
  out.swept = old.length;

  if (settings.paused) return { ...out, action: "paused" };
  let run = await store.currentRun();
  if (!run) {
    const pending = await store.pendingCount();
    const due = isRunDue(settings, pending, deps.now());
    if (!due) {
      if (settings.run_requested && pending <= 0) await store.clearRequested();
      return out;
    }
    run = await store.startRun(due);
    out.action = "started";
  }
  if (!(await store.lock(run.id, 90))) return { ...out, action: "locked" };
  await store.recoverStuck();

  const started = Date.now();
  while (Date.now() - started < budget) {
    if ((await store.settings()).paused) { out.action = "paused"; return out; }
    const u = await store.claim(run.id);
    if (!u) break;
    try {
      let read: (ReceiptRead & { country: string | null }) | null = null;
      try { read = await deps.read(u); } catch { await deps.sleep(pace * 2); read = await deps.read(u); } // one quick retry for a hiccup
      if (!read.rows.length || !read.store) throw new Error(!read.store ? "No shop name found" : "No prices found");
      await store.saveRead(u.id, read);
      out.read++;
    } catch (e) {
      await store.saveFailure(u.id, (e instanceof Error ? e.message : "Could not read it").slice(0, 200), u.attempts >= maxAttempts);
      if (u.attempts >= maxAttempts) out.failed++;
    }
    if (out.action === "idle") out.action = "worked";
    await deps.sleep(pace);
  }

  // finished when nothing waits any more; otherwise the caller continues
  const left = await store.pendingCount();
  if (left <= 0) {
    await store.finishRun(run.id, await store.runCounts(run.id));
    return { ...out, action: "finished", more: false };
  }
  return { ...out, action: out.action === "idle" ? "worked" : out.action, more: true };
}
