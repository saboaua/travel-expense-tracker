/** Which of your projects a receipt belongs to, from the store and the lines (pool chemicals -> a project called Pool). Pure, so it is unit-tested. */
import { norm } from "@/lib/receipt-types";

export type ProjectLite = { id: string; name: string };

/** Words that point to a kind of project, keyed by a word that may be in the project's name. */
const RELATED: Record<string, string[]> = {
  pool: ["pool", "piscina", "chlorine", "chlorin", "skimmer", "algaecide", "ph plus", "ph minus", "pool pump"],
  garden: ["garden", "jardin", "mulch", "fertilizer", "fertiliser", "soil", "lawn", "hose", "sprinkler", "planter"],
  kitchen: ["kitchen", "cabinet", "countertop", "faucet", "sink"],
  bathroom: ["bathroom", "toilet", "shower", "vanity", "tiles"],
  roof: ["roof", "roofing", "shingle", "gutter"],
  paint: ["paint", "primer", "roller", "brush"],
  car: ["car", "auto", "tire", "tyre", "brake", "motor oil"],
  boat: ["boat", "marine", "anchor", "outboard"],
};

const hasWord = (text: string, word: string) => ` ${text} `.includes(` ${word} `);

export function suggestProject(store: string, itemNames: string[], projects: ProjectLite[]): ProjectLite | null {
  const text = norm([store, ...itemNames].join(" "));
  if (!text) return null;
  for (const p of projects) {
    const tokens = norm(p.name).split(" ").filter((w) => w.length >= 3);
    for (const t of tokens) {
      if (hasWord(text, t)) return p;
      const related = Object.entries(RELATED).find(([k]) => k === t || k === t.replace(/s$/, ""))?.[1];
      if (related?.some((w) => hasWord(text, w))) return p;
    }
  }
  return null;
}
