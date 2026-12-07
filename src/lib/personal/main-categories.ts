/**
 * Personal section only: every category a purchase can be filed under belongs to one main category
 * (Food, Shopping, Home...). Receipt lines, quick spends and project expenses all read this one map,
 * so "where does my money go" is answered the same way on every screen. Business trips are not part of it.
 */
export const MAIN_CATEGORIES = ["Food", "Shopping", "Home", "Health & care", "Transport", "Bills", "Leisure", "Savings & other"] as const;
export type MainCategory = (typeof MAIN_CATEGORIES)[number];

/** The starting set: sub-category name -> main category. Admin can change it (the table's main column); this is the fallback. */
export const DEFAULT_MAIN_OF: Record<string, MainCategory> = {
  // Food
  "Produce": "Food", "Meat & Seafood": "Food", "Dairy & Eggs": "Food", "Bakery": "Food", "Pantry": "Food", "Beverages": "Food", "Snacks": "Food", "Frozen": "Food",
  "Food": "Food", "Dining": "Food", "Groceries": "Food", "Eating out": "Food", "Food & dining": "Food", "Coffee & snacks": "Food", "Street food": "Food",
  // Shopping
  "Clothing": "Shopping", "Electronics": "Shopping", "Toys & games": "Shopping", "Stationery & art": "Shopping", "Gifts": "Shopping", "Online": "Shopping", "Shopping": "Shopping",
  // Home
  "Household": "Home", "Tools": "Home", "Garden & hardware": "Home", "Pool": "Home", "Furniture & decor": "Home", "Appliances": "Home", "House": "Home", "Repairs & materials": "Home",
  // Health & care
  "Health": "Health & care", "Pharmacy": "Health & care", "Personal Care": "Health & care", "Personal care": "Health & care", "Doctor & dental": "Health & care", "Fitness": "Health & care",
  // Transport
  "Transport": "Transport", "Fuel": "Transport", "Bus & taxi": "Transport", "Parking & tolls": "Transport", "Car maintenance": "Transport",
  // Bills
  "Utilities": "Bills", "Phone & internet": "Bills", "Insurance": "Bills", "Loans": "Bills", "Subscriptions": "Bills",
  // Leisure
  "Entertainment": "Leisure", "Pet": "Leisure", "Pets": "Leisure", "Travel": "Leisure", "Gambling": "Leisure",
  // Savings & other
  "Savings": "Savings & other", "Other": "Savings & other",
};

const key = (s: string) => (s ?? "").trim().toLowerCase();

/** Admin's choices (rows of {name, main}) win over the starting set; a name on neither list falls under "Savings & other". */
export function mainOf(sub: string, fromTable?: { name: string; main?: string | null }[] | null): MainCategory {
  const k = key(sub);
  const own = fromTable?.find((r) => key(r.name) === k)?.main;
  const hit = MAIN_CATEGORIES.find((m) => key(m) === key(own ?? ""));
  if (hit) return hit;
  const def = Object.entries(DEFAULT_MAIN_OF).find(([n]) => key(n) === k)?.[1];
  return def ?? "Savings & other";
}

/** The sub-categories to show under a main category, in the order given. */
export const subsOf = (main: MainCategory, subs: string[], fromTable?: { name: string; main?: string | null }[] | null) => subs.filter((s) => mainOf(s, fromTable) === main);

/** The sub-categories offered under each main category when the person has none of their own there. */
export const STARTER_SUBS: Record<MainCategory, string[]> = {
  "Food": ["Eating out", "Coffee & snacks", "Groceries"],
  "Shopping": ["Clothing", "Electronics", "Gifts"],
  "Home": ["House", "Tools", "Garden & hardware", "Pool"],
  "Health & care": ["Personal care", "Pharmacy"],
  "Transport": ["Transport", "Fuel", "Bus & taxi"],
  "Bills": ["Utilities", "Phone & internet"],
  "Leisure": ["Entertainment", "Pets"],
  "Savings & other": ["Other"],
};

/**
 * Main -> sub for the quick spend picker: the person's own categories under their main (admin's choice first), then the starter ones.
 * `current` (a spend being changed) is always kept so its category is never lost.
 */
export function pickerGroups(rows: { name: string; main?: string | null }[], current?: string | null): { main: MainCategory; subs: string[] }[] {
  const names = rows.map((r) => r.name.trim()).filter(Boolean);
  if (current && !names.some((n) => key(n) === key(current))) names.push(current);
  return MAIN_CATEGORIES.map((main) => {
    const own = names.filter((n) => mainOf(n, rows) === main);
    const subs: string[] = [];
    for (const n of [...own, ...(own.length ? [] : STARTER_SUBS[main])]) if (!subs.some((x) => key(x) === key(n))) subs.push(n);
    return { main, subs };
  }).filter((g) => g.subs.length > 0);
}

/** Category names grouped under their main category, for a select with headings (Shopping > Clothing). Empty mains are left out. */
export function groupByMain(names: string[], rows?: { name: string; main?: string | null }[] | null): { main: MainCategory; names: string[] }[] {
  return MAIN_CATEGORIES.map((main) => ({ main, names: names.filter((n) => mainOf(n, rows) === main) })).filter((g) => g.names.length > 0);
}
