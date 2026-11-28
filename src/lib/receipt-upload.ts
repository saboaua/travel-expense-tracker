/** Community receipts, the person's side: the words for each status and the photo fingerprint (so the same receipt is never read twice). Pure, so it is unit-tested. */
import type { UploadStatus } from "@/lib/receipt-schedule";

export type UploadTone = "wait" | "work" | "review" | "done" | "bad";
export const STATUS_TEXT: Record<UploadStatus, { label: string; tone: UploadTone }> = {
  uploaded: { label: "Waiting to be read", tone: "wait" },
  reading: { label: "Being read", tone: "work" },
  ready: { label: "In review", tone: "review" },
  approved: { label: "Added", tone: "done" },
  rejected: { label: "Not used", tone: "bad" },
  failed: { label: "Could not read it", tone: "bad" },
  expired: { label: "Not reviewed in time", tone: "bad" },
};
export const statusOf = (s: string) => STATUS_TEXT[s as UploadStatus] ?? STATUS_TEXT.uploaded;

/** The line under a receipt's name. */
export function uploadNote(u: { status: string; price_count: number }): string {
  const n = u.price_count;
  switch (u.status) {
    case "uploaded": return "Uploaded";
    case "reading": return "This takes a few seconds";
    case "ready": return `${n} price${n === 1 ? "" : "s"} read`;
    case "approved": return `${n} price${n === 1 ? "" : "s"} added. Photo deleted`;
    case "rejected": return "Photo deleted";
    case "failed": return "Take a clearer photo and upload it again";
    default: return "Photo deleted";
  }
}

/** How many of the chosen photos can go now: the batch size, and what is left of today's cap. */
export const roomToUpload = (limits: { per_batch: number; per_day: number; used_today: number }): number => Math.max(0, Math.min(limits.per_batch, limits.per_day - limits.used_today));

/** The photo's SHA-256 as 64 hex characters. */
export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
