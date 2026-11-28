import { batchTick, isRunDue, isTooOld, localDay, nextReadingDay, readFromScan, toImportRows, type BatchDeps, type BatchSettings, type BatchStore, type ReceiptRead, type RunCounts, type Upload } from "../src/lib/receipt-batch";
import { roomToUpload, statusOf, uploadNote } from "../src/lib/receipt-upload";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { failed++; console.log(`FAIL ${msg}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); } else console.log(`PASS ${msg}`); };

const S: BatchSettings = { interval_days: 3, paused: false, run_requested: false, per_batch: 30, per_day: 30, keep_days: 14, last_run_at: null };
// Aruba is UTC-4: 07:10 UTC is 03:10 there
const at = (iso: string) => new Date(iso);

// ---- when a run is due
eq(localDay(at("2026-11-28T02:00:00Z")), "2026-11-27", "the day is the Aruba day, not the UTC day");
eq(isRunDue(S, 5, at("2026-11-28T07:10:00Z")), "schedule", "never read before: due");
eq(isRunDue({ ...S, last_run_at: "2026-11-28T07:10:00Z" }, 5, at("2026-11-30T07:10:00Z")), null, "2 days after a 3-day interval is not due");
eq(isRunDue({ ...S, last_run_at: "2026-11-28T07:10:00Z" }, 5, at("2026-12-01T07:10:00Z")), "schedule", "the third night is due even though a run lasts a few minutes");
eq(isRunDue({ ...S, last_run_at: "2026-11-28T07:10:00Z", interval_days: 2 }, 5, at("2026-11-30T07:10:00Z")), "schedule", "the interval is the admin's choice");
eq(isRunDue({ ...S, last_run_at: "2026-11-28T07:10:00Z", run_requested: true }, 5, at("2026-11-28T09:00:00Z")), "manual", "Start now runs at once");
eq(isRunDue({ ...S, run_requested: true }, 0, at("2026-11-28T09:00:00Z")), null, "nothing waiting, no run");
eq(isRunDue({ ...S, paused: true, run_requested: true }, 5, at("2026-11-28T09:00:00Z")), null, "paused never runs");
eq(nextReadingDay("2026-11-28T07:10:00Z", 3, at("2026-11-28T12:00:00Z")), "2026-12-01", "the next reading is the interval after the last");
eq(nextReadingDay(null, 3, at("2026-11-28T05:00:00Z")), "2026-11-28", "before the first reading, before 03:10 in Aruba: that same night");
eq(nextReadingDay(null, 3, at("2026-11-28T15:00:00Z")), "2026-11-29", "after the slot today: tomorrow");
eq(nextReadingDay("2026-11-20T07:10:00Z", 3, at("2026-11-28T15:00:00Z")), "2026-11-29", "an overdue reading is tonight, never the past");

// ---- old photos
eq([isTooOld("2026-11-01T00:00:00Z", 14, at("2026-11-16T00:00:00Z")), isTooOld("2026-11-10T00:00:00Z", 14, at("2026-11-16T00:00:00Z"))], [true, false], "a photo older than the limit is too old");

// ---- what a receipt read keeps
const scan = { store: "  Ling   and Sons ", currency: "AWG", bareDollar: false, items: [
  { name: "Coca-Cola 330 ml", quantity: 6, unit_price: 1.85, line_total: 11.1, category: "Drinks" },
  { name: "Tomatoes", quantity: 1.2, unit_price: 0, line_total: 5.94, category: "Produce", unit: "kg" },
  { name: "X", quantity: 1, unit_price: 3, line_total: 3, category: "Other" },
  { name: "Free sample", quantity: 1, unit_price: 0, line_total: 0, category: "Other" },
  { name: "Milk", quantity: 1, unit_price: 3.49, line_total: 3.49, category: "Dairy", unit: "ea" },
] };
const read = readFromScan(scan, "USD");
eq(read.store, "Ling and Sons", "the shop name is tidied");
eq(read.rows, [{ product: "Coca-Cola 330 ml", price: 1.85, unit: null }, { product: "Tomatoes", price: 4.95, unit: "kg" }, { product: "Milk", price: 3.49, unit: null }], "one price per item, a weight price per kg, one-letter names and zero prices dropped");
eq(readFromScan({ ...scan, currency: "USD", bareDollar: true }, "AWG").currency, "AWG", "a receipt that shows only $ uses the uploader's currency");
eq(readFromScan({ ...scan, currency: "USD", bareDollar: false }, "AWG").currency, "USD", "a receipt with a currency keeps it");
eq(JSON.stringify(read).includes("total") || JSON.stringify(read).includes("category"), false, "nothing but shop, names and prices is kept");
const imp = toImportRows(read, "AW");
eq(imp.rows.map((r) => [r.store_name, r.product_name, r.price, r.currency, r.country]), [["Ling and Sons", "Coca-Cola 330 ml", 1.85, "AWG", "AW"], ["Ling and Sons", "Tomatoes", 4.95, "AWG", "AW"], ["Ling and Sons", "Milk", 3.49, "AWG", "AW"]], "the rows are the same ones the Excel import makes, with the country");
eq(toImportRows({ store: null, currency: "AWG", rows: read.rows }, "AW").rows.length, 0, "no shop, nothing to import");

// ---- the person's side
eq([statusOf("ready").label, statusOf("approved").label, statusOf("nonsense").label], ["In review", "Added", "Waiting to be read"], "every status has words");
eq([uploadNote({ status: "ready", price_count: 14 }), uploadNote({ status: "ready", price_count: 1 }), uploadNote({ status: "approved", price_count: 22 })], ["14 prices read", "1 price read", "22 prices added. Photo deleted"], "the note under a receipt");
eq([roomToUpload({ per_batch: 30, per_day: 30, used_today: 0 }), roomToUpload({ per_batch: 30, per_day: 30, used_today: 25 }), roomToUpload({ per_batch: 10, per_day: 30, used_today: 0 }), roomToUpload({ per_batch: 30, per_day: 30, used_today: 40 })], [30, 5, 10, 0], "how many can go now: the batch size, and what is left of today");

// ---- the worker loop, against an in-memory store
type Rec = Upload & { status: string; nextTry: number; read?: ReceiptRead; error?: string; runId?: string; created: string; path: string | null };
function makeStore(settings: BatchSettings, recs: Rec[]) {
  let run: { id: string; done: boolean; counts?: RunCounts } | null = null;
  let locked = false;
  const log: string[] = [];
  const claimable = (now: number) => recs.filter((r) => r.status === "uploaded" && r.path && r.nextTry <= now);
  const store: BatchStore = {
    settings: async () => settings,
    pendingCount: async () => claimable(Date.now()).length,
    currentRun: async () => (run && !run.done ? { id: run.id } : null),
    startRun: async (t) => { run = { id: "run1", done: false }; settings.last_run_at = new Date().toISOString(); settings.run_requested = false; log.push(`start ${t}`); return { id: "run1" }; },
    clearRequested: async () => { settings.run_requested = false; log.push("cleared"); },
    lock: async () => { if (locked) return false; locked = true; return true; },
    recoverStuck: async () => { for (const r of recs) if (r.status === "reading") r.status = "uploaded"; },
    claim: async (id) => { const r = claimable(Date.now())[0]; if (!r) return null; r.status = "reading"; r.attempts++; r.runId = id; return { id: r.id, user_id: r.user_id, path: r.path, attempts: r.attempts }; },
    saveRead: async (id, rd) => { const r = recs.find((x) => x.id === id)!; r.status = "ready"; r.read = rd; },
    saveFailure: async (id, e, final) => { const r = recs.find((x) => x.id === id)!; r.error = e; if (final) r.status = "failed"; else { r.status = "uploaded"; r.nextTry = Date.now() + 86400000; } },
    runCounts: async (id) => ({ read: recs.filter((r) => r.runId === id && r.status === "ready").length, failed: recs.filter((r) => r.runId === id && r.status === "failed").length, prices: recs.filter((r) => r.runId === id && r.status === "ready").reduce((n, r) => n + (r.read?.rows.length ?? 0), 0) }),
    finishRun: async (id, c) => { run = { id, done: true, counts: c }; log.push(`finish ${JSON.stringify(c)}`); },
    expired: async (keep, now, limit) => recs.filter((r) => r.path && ["uploaded", "reading", "ready", "failed"].includes(r.status) && isTooOld(r.created, keep, now)).slice(0, limit).map((r) => ({ id: r.id, path: r.path })),
    markExpired: async (ids) => { for (const r of recs) if (ids.includes(r.id)) { r.status = "expired"; r.path = null; } },
  };
  return { store, log, unlock: () => { locked = false; }, run: () => run };
}
const rec = (id: string, over: Partial<Rec> = {}): Rec => ({ id, user_id: "u1", path: `u1/${id}.jpg`, attempts: 0, status: "uploaded", nextTry: 0, created: new Date().toISOString(), ...over });
const goodRead: ReceiptRead & { country: string | null } = { store: "Ling and Sons", currency: "AWG", rows: [{ product: "Milk", price: 3.49, unit: null }], country: "AW" };
const removed: string[] = [];
const deps = (reader: BatchDeps["read"]): BatchDeps => ({ read: reader, removePhoto: async (p) => { removed.push(p); }, now: () => new Date(), sleep: async () => {} });

(async () => {
  // a due run reads everything and finishes
  let recs = [rec("a"), rec("b"), rec("c")];
  let w = makeStore({ ...S }, recs);
  let r = await batchTick(w.store, deps(async () => goodRead), { paceMs: 0 });
  eq([r.action, r.more, r.read, r.failed], ["finished", false, 3, 0], "a due run reads every waiting receipt and finishes");
  eq(recs.map((x) => x.status), ["ready", "ready", "ready"], "the receipts wait for review");
  eq(w.run()?.counts, { read: 3, failed: 0, prices: 3 }, "the run records what it read");

  // nothing due: nothing happens
  w = makeStore({ ...S, last_run_at: new Date().toISOString() }, [rec("a")]);
  r = await batchTick(w.store, deps(async () => goodRead), { paceMs: 0 });
  eq([r.action, r.read], ["idle", 0], "inside the interval nothing is read");

  // paused
  w = makeStore({ ...S, paused: true, run_requested: true }, [rec("a")]);
  r = await batchTick(w.store, deps(async () => goodRead), { paceMs: 0 });
  eq([r.action, r.read], ["paused", 0], "paused reads nothing");

  // start now with nothing waiting clears the request
  w = makeStore({ ...S, run_requested: true }, []);
  await batchTick(w.store, deps(async () => goodRead), { paceMs: 0 });
  eq(w.log, ["cleared"], "a request with nothing to read is cleared");

  // a receipt that cannot be read waits for the next run, and after 3 tries is set aside; the others go on
  let calls = 0;
  recs = [rec("bad"), rec("ok")];
  w = makeStore({ ...S }, recs);
  r = await batchTick(w.store, deps(async (u) => { calls++; if (u.id === "bad") throw new Error("blurry"); return goodRead; }), { paceMs: 0 });
  eq([recs[0].status, recs[0].attempts, recs[1].status, r.read, r.action], ["uploaded", 1, "ready", 1, "finished"], "a failed receipt goes back to the queue and does not stop the others");
  eq(calls, 3, "a hiccup gets one quick retry");
  recs[0].attempts = 2; recs[0].nextTry = 0; w = makeStore({ ...S }, recs);
  r = await batchTick(w.store, deps(async () => { throw new Error("blurry"); }), { paceMs: 0 });
  eq([recs[0].status, r.failed], ["failed", 1], "after 3 tries it is set aside for the admin");

  // a receipt with no prices or no shop is a failure with a reason
  recs = [rec("empty")]; w = makeStore({ ...S }, recs);
  await batchTick(w.store, deps(async () => ({ ...goodRead, rows: [] })), { paceMs: 0 });
  eq(recs[0].error, "No prices found", "a receipt with no prices says so");
  recs = [rec("noshop")]; w = makeStore({ ...S }, recs);
  await batchTick(w.store, deps(async () => ({ ...goodRead, store: null })), { paceMs: 0 });
  eq(recs[0].error, "No shop name found", "a receipt with no shop says so");

  // a big batch continues: the time budget ends the step, more is true
  recs = Array.from({ length: 10 }, (_, i) => rec(`r${i}`)); w = makeStore({ ...S }, recs);
  r = await batchTick(w.store, deps(async () => goodRead), { paceMs: 0, budgetMs: 0 });
  eq([r.more, r.read], [true, 0], "when the step runs out of time it says more is waiting");

  // two callers at once: the second does not work
  recs = [rec("a")]; w = makeStore({ ...S }, recs);
  w.store.startRun("schedule"); await w.store.lock("run1", 90);
  r = await batchTick(w.store, deps(async () => goodRead), { paceMs: 0 });
  eq([r.action, r.read], ["locked", 0], "a run is held by one worker at a time");

  // a stuck receipt (a worker that stopped) is picked up again
  recs = [rec("stuck", { status: "reading", attempts: 1 })]; w = makeStore({ ...S }, recs);
  w.store.startRun("schedule");
  r = await batchTick({ ...w.store, pendingCount: async () => recs.filter((x) => x.status === "uploaded").length }, deps(async () => goodRead), { paceMs: 0 });
  eq([recs[0].status, r.read], ["ready", 1], "a receipt left half read is read again");

  // old photos are deleted first, even when paused
  recs = [rec("old", { created: new Date(Date.now() - 20 * 86400000).toISOString() }), rec("new")];
  w = makeStore({ ...S, paused: true }, recs);
  r = await batchTick(w.store, deps(async () => goodRead), { paceMs: 0 });
  eq([r.swept, removed, recs[0].status, recs[0].path, recs[1].status], [1, ["u1/old.jpg"], "expired", null, "uploaded"], "a photo past its limit is deleted and the receipt dropped");

  if (failed) { console.log(`${failed} failed`); process.exit(1); }
  console.log("receipt-batch: all checks passed");
})();
