import type { IconTone } from "@/lib/icon-tones";

/** The tools inside Global Settings > Directory, in the order they are listed. */
export const SUPERMARKET_TOOLS = [
  { id: "doit", href: "/admin/supermarkets/doit", title: "Do it Aruba Prices", sub: "Import the Do it price list from Excel", tone: "shop" as IconTone },
  { id: "places", href: "/admin/supermarkets/places", title: "Directory Places", sub: "Stores by category, GPS points, add a place", tone: "place" as IconTone },
  { id: "community", href: "/admin/supermarkets/community", title: "Community Prices Import", sub: "Add prices from Excel, they show as Confirmed", tone: "shop" as IconTone },
] as const;

/**
 * What each Global Settings card counts. Every card's number is the length of its list here, so nothing is typed twice.
 * tests/admin-tools.test.ts reads each page and fails when a page has a section this list does not know about.
 */
export const BRANDING_TOOLS = ["logo", "name-color", "documents", "contact"] as const;
export const CURRENCY_TOOLS = ["available", "add"] as const;
export const CATEGORY_TOOLS = ["travel", "groceries", "house", "quick"] as const;
export const TELEGRAM_TOOLS = ["settings", "how"] as const;
export const USER_TOOLS = ["users", "roles"] as const;
/** The parts of the Pro plan menu. */
export const PRO_TOOLS = ["people", "payments", "business", "plan_features", "grandfather", "limits", "trial", "accounting"] as const;
export const PRO_TOOL_COUNT = PRO_TOOLS.length;

/**
 * The tools inside Global Settings > Vacation & sick leave, in the order they are listed. The card's count and the page's sections both come from
 * this list, so adding a tool here updates the count and forces the page to show it.
 */
export const LEAVE_TOOLS = [
  { id: "plans", title: "Plan for one business", sub: "Give one business a plan, places and an end date" },
  { id: "features", title: "Feature switches", sub: "Turn export, AI scans and more on for one business" },
  { id: "free", title: "Free plan limits", sub: "How many people a free business can have" },
] as const;
export type LeaveToolId = (typeof LEAVE_TOOLS)[number]["id"];
