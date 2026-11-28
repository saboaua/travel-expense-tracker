/** The batch worker's database and reader (server only, service role). The loop itself is in receipt-batch.ts. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { extractGroceryChecked } from "@/lib/ocr-ai";
import { codeOfCountryName, countryOfCurrency, currencyOfCountry } from "@/lib/country";
import { BATCH_DEFAULTS, RECEIPT_BUCKET, readFromScan, type BatchDeps, type BatchSettings, type BatchStore, type ReceiptRead, type RunCounts, type Upload } from "@/lib/receipt-batch";

type Db = SupabaseClient;
const SETUP = "Run supabase/migration_receipt_batches.sql first.";
const fail = (e: { message: string }): never => { throw new Error(/relation|schema cache|function/i.test(e.message) ? SETUP : e.message); };
const DAY_MS = 86400000;

export const loadSettings = async (db: Db): Promise<BatchSettings> => {
  const r = await db.from("receipt_batch_settings").select("interval_days, paused, run_requested, per_batch, per_day, keep_days, last_run_at").eq("id", 1).maybeSingle();
  if (r.error) fail(r.error);
  return { ...BATCH_DEFAULTS, ...((r.data as Partial<BatchSettings> | null) ?? {}) };
};

export function supabaseStore(db: Db): BatchStore {
  const claimable = (q: ReturnType<ReturnType<Db["from"]>["select"]>) => q.eq("status", "uploaded").not("path", "is", null).or(`next_try_at.is.null,next_try_at.lte.${new Date().toISOString()}`);
  return {
    settings: () => loadSettings(db),
    async pendingCount() {
      const r = await claimable(db.from("receipt_uploads").select("id", { count: "exact", head: true }));
      if (r.error) fail(r.error);
      return r.count ?? 0;
    },
    async currentRun() {
      const r = await db.from("receipt_runs").select("id").eq("status", "running").order("started_at", { ascending: false }).limit(1);
      if (r.error) fail(r.error);
      return r.data?.[0] ? { id: String(r.data[0].id) } : null;
    },
    async startRun(trigger) {
      const r = await db.rpc("start_receipt_run", { p_trigger: trigger });
      if (r.error) fail(r.error);
      return { id: String(r.data) };
    },
    async clearRequested() { await db.from("receipt_batch_settings").update({ run_requested: false }).eq("id", 1); },
    async lock(runId, seconds) {
      const r = await db.rpc("lock_receipt_run", { p_run: runId, p_seconds: seconds });
      if (r.error) fail(r.error);
      return r.data === true;
    },
    // we hold the run, so any receipt still marked as being read belongs to a worker that stopped
    async recoverStuck() { await db.from("receipt_uploads").update({ status: "uploaded" }).eq("status", "reading"); },
    async claim(runId) {
      const r = await db.rpc("claim_next_receipt", { p_run: runId });
      if (r.error) fail(r.error);
      const row = (Array.isArray(r.data) ? r.data[0] : r.data) as { id: string; user_id: string; path: string | null; attempts: number } | undefined;
      return row ? { id: String(row.id), user_id: String(row.user_id), path: row.path, attempts: Number(row.attempts) || 0 } : null;
    },
    async saveRead(id, read) {
      const r = await db.from("receipt_uploads").update({ status: "ready", store: read.store, currency: read.currency, country: read.country, rows: read.rows, price_count: read.rows.length, read_at: new Date().toISOString(), error: null }).eq("id", id);
      if (r.error) fail(r.error);
    },
    async saveFailure(id, error, final) {
      const next = new Date(Date.now() + DAY_MS).toISOString();
      const r = await db.from("receipt_uploads").update(final ? { status: "failed", error } : { status: "uploaded", error, next_try_at: next }).eq("id", id);
      if (r.error) fail(r.error);
    },
    async runCounts(runId): Promise<RunCounts> {
      const count = async (statuses: string[]) => (await db.from("receipt_uploads").select("id", { count: "exact", head: true }).eq("run_id", runId).in("status", statuses)).count ?? 0;
      const sums = await db.from("receipt_uploads").select("price_count").eq("run_id", runId).in("status", ["ready", "approved", "rejected"]).limit(5000);
      const prices = ((sums.data ?? []) as { price_count: number }[]).reduce((n, r) => n + (Number(r.price_count) || 0), 0);
      return { read: await count(["ready", "approved", "rejected"]), failed: await count(["failed"]), prices };
    },
    async finishRun(runId, c) {
      await db.from("receipt_runs").update({ status: "done", finished_at: new Date().toISOString(), read: c.read, failed: c.failed, prices: c.prices, lock_until: null }).eq("id", runId);
    },
    async expired(keepDays, now, limit) {
      const cutoff = new Date(now.getTime() - keepDays * DAY_MS).toISOString();
      const r = await db.from("receipt_uploads").select("id, path").in("status", ["uploaded", "reading", "ready", "failed"]).lt("created_at", cutoff).limit(limit);
      if (r.error) fail(r.error);
      return ((r.data ?? []) as { id: string; path: string | null }[]).map((x) => ({ id: String(x.id), path: x.path }));
    },
    async markExpired(ids) {
      if (ids.length) await db.from("receipt_uploads").update({ status: "expired", path: null, rows: null, price_count: 0 }).in("id", ids);
    },
  };
}

/** Downloads the photo and reads it with the same receipt reader people use, for the uploader's country. */
export function supabaseDeps(db: Db): BatchDeps {
  return {
    async read(u: Upload): Promise<ReceiptRead & { country: string | null }> {
      if (!u.path) throw new Error("The photo is gone");
      const file = await db.storage.from(RECEIPT_BUCKET).download(u.path);
      if (file.error || !file.data) throw new Error("Could not open the photo");
      const mime = file.data.type && file.data.type.startsWith("image/") ? file.data.type : "image/jpeg";
      const prof = await db.from("profiles").select("home_country").eq("id", u.user_id).maybeSingle();
      const home = codeOfCountryName((prof.data as { home_country?: string | null } | null)?.home_country ?? null);
      const fallback = currencyOfCountry(home) ?? "AWG";
      const scan = await extractGroceryChecked({ data: new Uint8Array(await file.data.arrayBuffer()), mime }, { currency: fallback });
      const read = readFromScan(scan, fallback);
      return { ...read, country: home ?? countryOfCurrency(read.currency) };
    },
    async removePhoto(path) { await db.storage.from(RECEIPT_BUCKET).remove([path]); },
    now: () => new Date(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}
