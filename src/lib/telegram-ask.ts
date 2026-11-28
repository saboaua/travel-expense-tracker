/**
 * Asking the Telegram bot: what a message means and how a product name is matched. Pure; nothing here touches Telegram or the database.
 * Commands and plain sentences are read by rules first (cheap and predictable). Only a sentence the rules cannot read goes to the AI,
 * which just picks one of the fixed questions below. It never writes a query.
 */
import { parseCommand } from "@/lib/telegram-commands";

export type Ask =
  | { kind: "price"; q: string }
  | { kind: "budget" }
  | { kind: "bills" }
  | { kind: "list" }
  | { kind: "add"; item: string }
  | { kind: "idea"; text: string };

/** Questions the person can ask. Everything else is not a question for this bot. */
export const ASK_KINDS = ["price", "budget", "bills", "list", "add"] as const;
export const IDEA_MAX = 1000;
export const IDEAS_PER_DAY = 5;

export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const clean = (s: string) => s.replace(/[?!.]+$/g, "").replace(/\s+/g, " ").trim();

/** "Corona Extra today?" -> "corona extra" */
export function cleanProduct(raw: string): string {
  let s = norm(raw).replace(/[?!.,]+/g, " ");
  s = s.replace(/\b(right now|at the moment|today|tonight|in aruba|at the supermarket|at the store|please|pls)\b/g, " ");
  s = s.replace(/^(a|an|the|some|my)\s+/, "");
  return s.replace(/\s+/g, " ").trim().slice(0, 80);
}

/** What the message asks, or null when the rules cannot tell. */
export function parseAsk(text: string): Ask | null {
  const cmd = parseCommand(text);
  if (cmd) {
    const rest = text.trim().replace(/^\/\S+\s*/, "");
    if (cmd.name === "price") return { kind: "price", q: cleanProduct(rest) };
    if (cmd.name === "budget") return { kind: "budget" };
    if (cmd.name === "bills") return { kind: "bills" };
    if (cmd.name === "list") return { kind: "list" };
    if (cmd.name === "add") return { kind: "add", item: clean(rest).slice(0, 160) };
    if (cmd.name === "idea") return { kind: "idea", text: rest.trim().slice(0, IDEA_MAX) };
    return null;
  }
  const t = norm(text).trim();
  if (!t) return null;
  const add = t.match(/^(?:please\s+)?(?:add|put)\s+(.+?)(?:\s+(?:to|on|in|into)\s+(?:my|the|our)\s+(?:shopping\s+)?list)?[?!.]*$/);
  if (add && add[1].trim()) return { kind: "add", item: clean(text.trim().replace(/^(?:please\s+)?(?:add|put)\s+/i, "").replace(/\s+(?:to|on|in|into)\s+(?:my|the|our)\s+(?:shopping\s+)?list[?!.]*$/i, "")).slice(0, 160) };
  if (/\bbudget\b/.test(t)) return { kind: "budget" };
  if (/\b(bills?|payments?)\b/.test(t) && /\b(due|next|upcoming|coming|owe|pay)\b/.test(t) || /\bwhat do i owe\b/.test(t)) return { kind: "bills" };
  if (/\b(my|the|our)\s+(shopping\s+)?list\b/.test(t) && /\b(show|see|read|what|whats|send)\b/.test(t) || /\bwhat do i need to buy\b/.test(t)) return { kind: "list" };
  const price =
    t.match(/\b(?:price|prices|cost)\s+(?:of|for)\s+(.+)/) ||
    t.match(/\bhow much (?:is|are|does|do)\s+(.+?)(?:\s+cost)?[?!. ]*$/) ||
    t.match(/\bwhere (?:is|are|can i (?:buy|get)|to (?:buy|get))\s+(.+?)\s+(?:the\s+)?(?:cheapest|cheaper|cheap|best price)/) ||
    t.match(/\b(?:cheapest|best price (?:for|on))\s+(.+)/) ||
    t.match(/\bprice (?:check )?(.+)/);
  if (price) { const q = cleanProduct(price[1]); if (q) return { kind: "price", q }; }
  return null;
}

/** Validates what the AI picked. Anything outside the fixed questions is dropped. */
export function askFromAi(raw: unknown): Ask | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const q = typeof o.query === "string" ? o.query : "";
  switch (o.intent) {
    case "price": { const p = cleanProduct(q); return p ? { kind: "price", q: p } : null; }
    case "budget": return { kind: "budget" };
    case "bills": return { kind: "bills" };
    case "list": return { kind: "list" };
    case "add": { const item = clean(q).slice(0, 160); return item ? { kind: "add", item } : null; }
    default: return null;
  }
}

// ---- matching a product name ----
const STOP = new Set(["of", "the", "a", "an", "and", "for", "in", "with", "de", "la", "el"]);
const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);
const tokens = (s: string) => words(s).filter((w) => !STOP.has(w));

export type Candidate = { key: string; text: string };

/** Products whose name holds every word of the question (a word may be the start of a longer one), best first. */
export function rankProducts(query: string, items: Candidate[]): Candidate[] {
  const q = tokens(query);
  if (!q.length) return [];
  const scored: { c: Candidate; score: number }[] = [];
  for (const c of items) {
    const w = words(c.text);
    let hit = 0;
    let ok = true;
    for (const t of q) {
      const m = w.find((x) => x === t) ?? w.find((x) => x.startsWith(t) && t.length >= 3);
      if (!m) { ok = false; break; }
      hit += t.length;
    }
    if (!ok) continue;
    const exact = norm(c.text).trim() === q.join(" ") ? 1 : 0;
    scored.push({ c, score: exact * 100 + hit / Math.max(1, w.join("").length) });
  }
  return scored.sort((a, b) => b.score - a.score || a.c.text.length - b.c.text.length).map((x) => x.c);
}

/** One clear match answers straight away; a few ask which; too many ask for more words. */
export function pickProduct(query: string, items: Candidate[]): { kind: "none" } | { kind: "one"; c: Candidate } | { kind: "choose"; options: Candidate[] } | { kind: "many" } {
  const r = rankProducts(query, items);
  if (!r.length) return { kind: "none" };
  if (r.length === 1) return { kind: "one", c: r[0] };
  if (norm(r[0].text).trim() === tokens(query).join(" ")) return { kind: "one", c: r[0] };
  if (r.length <= 4) return { kind: "choose", options: r };
  return { kind: "many" };
}

// ---- callbacks (Telegram allows 64 bytes) ----
export const productCallback = (key: string) => `ap:${key}`.slice(0, 64);
export const parseProductCallback = (data: string) => (data.startsWith("ap:") ? data.slice(3) : null);
/** A callback holds at most 61 characters of the key, so the product is found by its start. */
export const findByPrefix = <T extends { key: string }>(prefix: string, items: T[]): T | null => items.find((i) => i.key === prefix) ?? items.find((i) => i.key.startsWith(prefix)) ?? null;
