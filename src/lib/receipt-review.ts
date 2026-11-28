/** Community receipts, the admin's side (server only, service role): flags for each read receipt, approving into the community prices, rejecting. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { normStore } from "@/lib/personal/basket";
import { storeKey } from "@/lib/personal/community";
import { splitFarOff } from "@/lib/personal/price-import";
import { RECEIPT_BUCKET, toImportRows, type ReceiptRead } from "@/lib/receipt-batch";
import type { SharedRow } from "@/lib/personal/community";

type Db = SupabaseClient;
export type StoredRead = ReceiptRead & { country: string | null };
export type Flags = { unknownStore: boolean; farOff: number; noPrices: boolean; clean: boolean };
export const SETUP = "Run supabase/migration_receipt_batches.sql first.";

/** Pure: what makes a read receipt need a look. Clean means a shop we know, prices near the usual, and at least one price. */
export function receiptFlags(read: StoredRead, existing: Map<string, number[]>, storeKnown: boolean): Flags {
  const { rows } = toImportRows(read, read.country);
  const farOff = splitFarOff(rows, existing).farOff.length;
  const noPrices = rows.length === 0;
  return { unknownStore: !storeKnown, farOff, noPrices, clean: storeKnown && farOff === 0 && !noPrices };
}

const threeMonthsAgo = () => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 2, 1)).toISOString().slice(0, 10);

/** Prices already shared for these products over the last 3 months, to judge far-off ones. */
export async function existingPrices(db: Db, rows: SharedRow[]): Promise<Map<string, number[]>> {
  const existing = new Map<string, number[]>();
  const keys = [...new Set(rows.map((r) => r.product_key))];
  for (let i = 0; i < keys.length; i += 150) {
    const { data, error } = await db.from("shared_prices").select("product_key, price").in("product_key", keys.slice(i, i + 150)).gte("month", threeMonthsAgo()).limit(10000);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) existing.set(r.product_key, [...(existing.get(r.product_key) ?? []), Number(r.price)]);
  }
  return existing;
}

/** Which of these shop names are already known: a shop with shared prices or one on the directory map. */
export async function knownStores(db: Db, stores: string[]): Promise<Set<string>> {
  const keys = [...new Set(stores.map((s) => storeKey(s)).filter(Boolean))];
  const known = new Set<string>();
  if (!keys.length) return known;
  const a = await db.from("shared_prices").select("store_key").in("store_key", keys).limit(5000);
  if (a.error) throw new Error(a.error.message);
  for (const r of a.data ?? []) known.add(r.store_key);
  const spaced = [...new Set(stores.map((s) => normStore(s)).filter(Boolean))];
  const b = await db.from("supermarket_places").select("name_key").in("name_key", [...spaced, ...keys]).limit(5000);
  if (!b.error) for (const r of b.data ?? []) known.add(storeKey(String(r.name_key)));
  return known;
}

export type Ready = { id: string; store: string | null; currency: string | null; country: string | null; rows: { product: string; price: number; unit: string | null }[]; price_count: number; created_at: string; path: string | null };
const COLS = "id, store, currency, country, rows, price_count, created_at, path";

/** Every read receipt waiting for review, with its flags. */
export async function readyWithFlags(db: Db, limit = 300): Promise<(Ready & { flags: Flags })[]> {
  const r = await db.from("receipt_uploads").select(COLS).eq("status", "ready").order("created_at", { ascending: true }).limit(limit);
  if (r.error) throw new Error(r.error.message);
  const list = (r.data ?? []) as Ready[];
  const reads = list.map((u) => ({ u, read: { store: u.store, currency: u.currency || "AWG", rows: Array.isArray(u.rows) ? u.rows : [], country: u.country } as StoredRead }));
  const all = reads.flatMap((x) => toImportRows(x.read, x.read.country).rows);
  const [existing, known] = await Promise.all([existingPrices(db, all), knownStores(db, list.map((u) => u.store).filter((s): s is string => !!s))]);
  return reads.map(({ u, read }) => ({ ...u, flags: receiptFlags(read, existing, !!u.store && known.has(storeKey(u.store))) }));
}

export type Approved = { ok: true; added: number; leftOut: number } | { ok: false; error: string; status: number };

/** Adds a receipt's prices to the community prices (Confirmed at once, like the Excel import), deletes its photo and marks it Added. */
export async function approveReceipt(db: Db, id: string, adminId: string, edit?: { store: string; currency: string; rows: { product: string; price: number; unit: string | null }[] }): Promise<Approved> {
  const r = await db.from("receipt_uploads").select(COLS).eq("id", id).eq("status", "ready").maybeSingle();
  if (r.error) throw new Error(r.error.message);
  const u = r.data as Ready | null;
  if (!u) return { ok: false, error: "That receipt is no longer waiting for review.", status: 404 };
  const read = { store: (edit?.store ?? u.store) || null, currency: edit?.currency ?? u.currency ?? "AWG", rows: edit?.rows ?? (Array.isArray(u.rows) ? u.rows : []) };
  const { rows } = toImportRows(read, u.country);
  if (!rows.length) return { ok: false, error: "There are no usable prices, or no shop name. Fix it or reject the receipt.", status: 400 };
  const { kept, farOff } = splitFarOff(rows, await existingPrices(db, rows));
  if (!kept.length) return { ok: false, error: "Every price is far from the usual price. Check them, or reject the receipt.", status: 400 };
  const batch = randomUUID();
  const imp = await db.rpc("import_prices", { batch, rows: kept });
  if (imp.error) throw new Error(imp.error.message);
  const added = Number(imp.data) || 0;
  if (u.path) await db.storage.from(RECEIPT_BUCKET).remove([u.path]);
  const up = await db.from("receipt_uploads").update({ status: "approved", price_count: added, rows: null, path: null, decided_at: new Date().toISOString(), decided_by: adminId }).eq("id", id);
  if (up.error) throw new Error(up.error.message);
  return { ok: true, added, leftOut: farOff.length };
}

/** Deletes the photo and marks the receipt Not used. */
export async function rejectReceipt(db: Db, id: string, adminId: string): Promise<boolean> {
  const r = await db.from("receipt_uploads").select("path").eq("id", id).in("status", ["ready", "failed"]).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  if (!r.data) return false;
  if (r.data.path) await db.storage.from(RECEIPT_BUCKET).remove([r.data.path]);
  const up = await db.from("receipt_uploads").update({ status: "rejected", rows: null, path: null, decided_at: new Date().toISOString(), decided_by: adminId }).eq("id", id);
  if (up.error) throw new Error(up.error.message);
  return true;
}
