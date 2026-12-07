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
  "Groceries": "Food", "Eating out": "Food", "Food & dining": "Food", "Coffee & snacks": "Food", "Street food": "Food",
  // Shopping
  "Clothing": "Shopping", "Electronics": "Shopping", "Toys & games": "Shopping", "Stationery & art": "Shopping", "Gifts": "Shopping", "Online": "Shopping", "Shopping": "Shopping",
  // Home
  "Household": "Home", "Tools": "Home", "Garden & hardware": "Home", "Pool": "Home", "Furniture & decor": "Home", "Appliances": "Home", "House": "Home", "Repairs & materials": "Home",
  // Health & care
  "Pharmacy": "Health & care", "Personal Care": "Health & care", "Personal care": "Health & care", "Doctor & dental": "Health & care", "Fitness": "Health & care",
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
