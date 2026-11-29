/**
 * One way to decide that a shared price is for the same product as one of yours, used by the Price tracker, Best Prices, Best store and the
 * Smart cart. Shops print one item many ways ("Doritos Sweet Chili", "Doritos Sweet Chili 9.75 oz", "... Tortilla Chips"), so the match
 * is by the words that make the product (filler words and label wording left out) plus the size, never by an exact key. Pure, so it is unit-tested.
 */
import { coreWords, productWords, type Product } from "@/lib/personal/price-compare";
import type { CommunityRow } from "@/lib/personal/community";

/** Words a shop adds to a name that do not make it another product */
export const FILLER = new Set(["chip", "chips", "tortilla", "flavored", "flavoured", "snack", "snacks", "bag"]);
export const productSig = (name: string): string => coreWords(productWords(name)).filter((w) => !FILLER.has(w)).sort().join(" ");
const sizeNorm = (s: string | null | undefined) => (s ? s.toLowerCase().replace(/\s+/g, "") : null);
/** The unit part of a shared product key ("AWG|coca cola|330 ml|kg" -> "kg") */
const unitOfKey = (key: string) => key.split("|")[3] ?? "";

type Wanted = Pick<Product, "name" | "names" | "size" | "currency" | "unit">;

/**
 * The shared rows that are this product. Same words and unit; the same size, or a row with no size. A product with no size only takes
 * rows that all agree on one size: when shops list two sizes, a receipt that does not say which one is never guessed into either.
 */
export function matchCommunity(p: Wanted, rows: CommunityRow[]): CommunityRow[] {
  const sigs = new Set([p.name, ...p.names.map((n) => n.name)].map(productSig).filter(Boolean));
  if (!sigs.size) return [];
  const same = rows.filter((r) => r.currency === p.currency && unitOfKey(r.product_key) === (p.unit ?? "") && sigs.has(productSig(r.product_name)));
  const ps = sizeNorm(p.size);
  if (ps) return same.filter((r) => { const rs = sizeNorm(r.size_label); return rs === null || rs === ps; });
  const sizes = new Set(same.map((r) => sizeNorm(r.size_label)).filter(Boolean));
  return sizes.size <= 1 ? same : [];
}

/** What to ask the database for one product: every word of the name, in any order (filler words left out). */
export function lookupNames(products: Pick<Product, "name" | "names">[]): string[] {
  const out = new Set<string>();
  for (const p of products) for (const n of [p.name, ...p.names.map((x) => x.name)]) {
    const words = coreWords(productWords(n)).filter((w) => !FILLER.has(w));
    if (words.length) out.add(words.join(" "));
  }
  return [...out].slice(0, 200);
}
