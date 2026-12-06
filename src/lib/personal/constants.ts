export type PersonalKind = "home_project" | "personal_trip";

const PROJECT_CATEGORIES = ["Materials", "Tools", "Labor", "Permits & Fees", "Delivery", "Appliances", "Furniture", "Decor", "Other"];
const TRAVEL_CATEGORIES = ["Flights", "Lodging", "Food", "Transport", "Activities", "Shopping", "Other"];
export const GROCERY_CATEGORIES = [
  "Produce", "Meat & Seafood", "Dairy & Eggs", "Bakery", "Pantry", "Beverages", "Snacks", "Frozen", "Household", "Personal Care", "Pet", "Stationery & art", "Clothing", "Electronics", "Toys & games", "Garden & hardware", "Pharmacy", "Pool", "Tools", "Shopping", "Other",
];

export const KIND_META: Record<
  PersonalKind,
  { label: string; plural: string; path: string; categories: string[]; noun: string }
> = {
  home_project: { label: "Project", plural: "Projects", path: "/personal/projects", categories: PROJECT_CATEGORIES, noun: "project" },
  personal_trip: { label: "Personal trip", plural: "Personal Travel", path: "/personal/travel", categories: TRAVEL_CATEGORIES, noun: "trip" },
};

export type PersonalProject = {
  id: string;
  user_id: string;
  kind: PersonalKind;
  name: string;
  destination: string | null;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
  budget: number | null;
  currency: string;
  status: "active" | "completed";
  created_at: string;
  /** From migration_project_types.sql: a ready type key, or "custom" with the three fields below. Missing means Home. */
  project_type?: string | null;
  type_label?: string | null;
  type_icon?: string | null;
  type_color?: string | null;
};

export type PersonalExpense = {
  id: string;
  project_id: string;
  merchant: string | null;
  amount: number;
  currency: string;
  exchange_rate: number;
  amount_usd: number;
  category: string;
  expense_date: string;
  notes: string | null;
  receipt_path: string | null;
  paid_with?: string | null;
};
