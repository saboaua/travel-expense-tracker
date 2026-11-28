/** Community receipts, the schedule and the shared words. No server-only imports, so the upload page can use it too. */

export const RECEIPT_BUCKET = "community-receipts";
/** A receipt that could not be read this many times is set aside for the admin (Try again or Reject). */
export const MAX_ATTEMPTS = 3;
export type UploadStatus = "uploaded" | "reading" | "ready" | "failed" | "approved" | "rejected" | "expired";
export type BatchSettings = { interval_days: number; paused: boolean; run_requested: boolean; per_batch: number; per_day: number; keep_days: number; last_run_at: string | null };
export const BATCH_DEFAULTS: BatchSettings = { interval_days: 3, paused: false, run_requested: false, per_batch: 30, per_day: 30, keep_days: 14, last_run_at: null };

/** The batch reading runs overnight, Aruba time. Its slot is set in vercel.json. */
export const BATCH_TIMEZONE = "America/Aruba";
const SLOT_MINUTES = 3 * 60 + 10; // 03:10, the batch slot

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: BATCH_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: BATCH_TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** The calendar day in Aruba, "2026-11-28". */
export const localDay = (d: Date): string => dayFmt.format(d);
const dayNumber = (iso: string): number => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
const dayFromNumber = (n: number): string => new Date(n * 86400000).toISOString().slice(0, 10);

/** The day of the next scheduled reading: the interval after the last one, and never before the coming 03:10 slot. */
export function nextReadingDay(lastRunAt: string | null, intervalDays: number, now: Date): string {
  const today = dayNumber(localDay(now));
  const [hh, mm] = timeFmt.format(now).split(":").map(Number);
  const earliest = hh * 60 + mm >= SLOT_MINUTES ? today + 1 : today;
  if (!lastRunAt) return dayFromNumber(earliest);
  return dayFromNumber(Math.max(earliest, dayNumber(localDay(new Date(lastRunAt))) + Math.max(1, Math.round(intervalDays))));
}

/** Should a run start now? A manual request starts one at once; otherwise one starts on the first night the interval has passed. Nothing to read, no run. */
export function isRunDue(s: BatchSettings, pending: number, now: Date): "manual" | "schedule" | null {
  if (s.paused || pending <= 0) return null;
  if (s.run_requested) return "manual";
  if (!s.last_run_at) return "schedule";
  return dayNumber(localDay(now)) >= dayNumber(localDay(new Date(s.last_run_at))) + Math.max(1, Math.round(s.interval_days)) ? "schedule" : null;
}

/** A photo kept longer than the limit is deleted whatever its state, and the receipt is dropped. */
export const isTooOld = (createdAt: string, keepDays: number, now: Date): boolean => now.getTime() - Date.parse(createdAt) > keepDays * 86400000;

