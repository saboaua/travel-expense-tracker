/** The parts of Manage. The owner always has all of them; HR has the ones the owner switched on. The database repeats this rule (leave_can_section). */
import type { Role } from "@/lib/leave/permissions";

export const SECTIONS = [
  { id: "people", label: "People", hint: "Add or remove people, roles, approvers and the schedule" },
  { id: "staff", label: "Staff", hint: "Days a year, extra days and leave taken before the app" },
  { id: "import", label: "Import", hint: "Upload leave taken before the app from an Excel sheet" },
  { id: "holidays", label: "Holidays", hint: "Public holidays" },
  { id: "closures", label: "Closures", hint: "Days the whole business is closed" },
  { id: "notices", label: "Notices", hint: "Who is told about requests and sick reports" },
  { id: "history", label: "History", hint: "The log of every change" },
  { id: "settings", label: "Settings", hint: "Business name, approval and defaults" },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];
export const SECTION_IDS: readonly SectionId[] = SECTIONS.map((s) => s.id);
export const isSection = (v: unknown): v is SectionId => SECTION_IDS.includes(v as SectionId);
export const cleanSections = (v: unknown): SectionId[] => (Array.isArray(v) ? v.filter(isSection) : [...SECTION_IDS]);

/** Can this role open this part of Manage? */
export function canSection(role: Role | undefined, hrSections: readonly string[] | undefined, id: SectionId): boolean {
  if (role === "owner") return true;
  if (role === "hr") return cleanSections(hrSections ?? SECTION_IDS).includes(id);
  return false;
}
/** The parts of Manage this person sees. */
export const sectionsFor = (role: Role | undefined, hrSections: readonly string[] | undefined) => SECTIONS.filter((s) => canSection(role, hrSections, s.id));
