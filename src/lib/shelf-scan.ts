/** Sends a shelf label photo to the AI reader and says plainly what happened. The photo is not kept. */
import { compressReceiptImage } from "@/lib/compress-image";
import { aiFallbackText } from "@/lib/receipt-extract";
import { MAX_LABELS, parseShelfText, unreadable, type ShelfLabelScan, type ShelfRow } from "@/lib/shelf-label";

export type ShelfScanOutcome = { ok: true; scans: ShelfRow[]; basic?: boolean } | { ok: false; reason: "offline" | "quota" | "limit" | "unavailable" | "unreadable"; why?: string };

export const SHELF_SCAN_MESSAGE: Record<Exclude<Extract<ShelfScanOutcome, { ok: false }>["reason"], never>, string> = {
  offline: "You are offline. Connect to scan, or type the price in.",
  quota: "Your AI scans for this month are used up. Type the price in instead.",
  limit: "Too many scans this hour. Type the price in, or try again later.",
  unavailable: "Scanning is not available right now. Type the price in instead.",
  unreadable: "Could not read this label. Hold the phone closer so the name and price fill the photo, and avoid glare.",
};

async function askAiForLabel(file: File, currency: string): Promise<ShelfScanOutcome> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, reason: "offline" };
  let img = file;
  try { img = await compressReceiptImage(file, { maxSide: 2600, quality: 0.85 }); } catch { /* the server explains if it cannot use it */ }
  const form = new FormData();
  form.append("file", img);
  form.append("mode", "shelf");
  form.append("currency", currency);
  try {
    const res = await fetch("/api/ocr", { method: "POST", body: form, signal: AbortSignal.timeout(45000) });
    if (typeof window !== "undefined") window.dispatchEvent(new Event("lifolio:ai-scan"));
    if (res.ok) {
      const body = (await res.json()) as { result?: ShelfLabelScan; labels?: ShelfRow[] };
      // the server already cleaned the answer: every tag when it sends a list, one label from an older answer
      const list = Array.isArray(body.labels) ? body.labels : body.result ? [body.result as ShelfRow] : [];
      const scans: ShelfRow[] = list.slice(0, MAX_LABELS).map((r) => ({ product: r.product ?? null, size: r.size ?? null, price: typeof r.price === "number" ? r.price : null, sale: r.sale === true, usedCurrency: r.usedCurrency ?? null, cutOff: r.cutOff === true })).filter((r) => !unreadable(r));
      return scans.length ? { ok: true, scans } : { ok: false, reason: "unreadable" };
    }
    const body = (await res.json().catch(() => ({}))) as { reason?: string; upstream?: string | null };
    if (body.reason === "quota") return { ok: false, reason: "quota" };
    if (body.reason === "limit") return { ok: false, reason: "limit" };
    const code = body.reason === "ai_failed" ? `ai_failed${body.upstream ? `_${body.upstream}` : ""}` : body.reason || `http_${res.status}`;
    return { ok: false, reason: "unavailable", why: aiFallbackText(code) };
  } catch (e) {
    return { ok: false, reason: "unavailable", why: e instanceof Error && e.name === "TimeoutError" ? "the AI reader took too long" : "no connection to the AI reader" };
  }
}

/** The phone reads the label itself (basic OCR). Only used when the AI readers could not. */
async function readOnPhone(file: File, currency: string): Promise<ShelfRow | null> {
  try {
    const { runReceiptOcr } = await import("@/lib/ocr");
    const r = await Promise.race([runReceiptOcr(file, { currency }), new Promise<null>((res) => setTimeout(() => res(null), 40000))]);
    if (!r) return null;
    const scan = parseShelfText(r.rawText, currency);
    return unreadable(scan) ? null : { ...scan, cutOff: false };
  } catch { return null; }
}

/** AI first (Gemini, then Groq on the server); if both fail or find nothing, the phone reads it. */
export async function scanShelfLabel(file: File, currency: string): Promise<ShelfScanOutcome> {
  const ai = await askAiForLabel(file, currency);
  if (ai.ok) return ai;
  const basic = await readOnPhone(file, currency);
  return basic ? { ok: true, scans: [basic], basic: true } : ai;
}
