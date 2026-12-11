/** The form the field person fills in when a job is finished: what the owner can ask, checks, suggestions per trade, and how the answers are kept. Pure functions, unit-tested. */
export type FieldType = "text" | "number" | "yesno" | "choice" | "photo";
export type JobField = { id: string; org_id: string; kind: string | null; label: string; field_type: FieldType; options: string[]; required: boolean; sort: number };
export const FIELD_COLS = "id, org_id, kind, label, field_type, options, required, sort";
export const FIELD_TYPES: readonly { id: FieldType; label: string }[] = [
  { id: "text", label: "Text" }, { id: "number", label: "Number" }, { id: "yesno", label: "Yes or no" }, { id: "choice", label: "Choice" }, { id: "photo", label: "Photos" },
];
export const fieldTypeLabel = (t: FieldType) => FIELD_TYPES.find((x) => x.id === t)?.label ?? t;
export const MAX_PHOTOS = 6;

/** How an answer is kept on the job: the label and type travel with it, so a report still reads well after the owner renames a field. */
export type Answer = { l: string; t: FieldType; v: unknown };
export type Answers = Record<string, Answer>;

/** The fields that apply to a job type (those for every type, and those for this one), in the owner's order. */
export const fieldsFor = (fields: JobField[], kind: string): JobField[] => fields.filter((f) => f.kind === null || f.kind === kind).sort((a, b) => a.sort - b.sort);

export const isAnswered = (v: unknown): boolean => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0);

export type FieldInput = { label: string; field_type: FieldType; options: string; required: boolean; kind: string };
export const parseOptions = (text: string): string[] => [...new Set(text.split(/[\n,]/).map((o) => o.trim()).filter(Boolean))].slice(0, 12).map((o) => o.slice(0, 40));
export function validateField(v: FieldInput): string | null {
  if (!v.label.trim()) return "Give the field a name, like Gas pressure.";
  if (v.label.trim().length > 80) return "The name can be up to 80 characters.";
  if (v.field_type === "choice" && parseOptions(v.options).length < 2) return "Add at least two choices, separated by commas.";
  return null;
}
export const fieldRow = (v: FieldInput) => ({ label: v.label.trim(), field_type: v.field_type, options: v.field_type === "choice" ? parseOptions(v.options) : [], required: v.required, kind: v.kind || null });

/** Checks the form before it is sent: required fields answered, numbers that are numbers. */
export function validateForm(fields: JobField[], values: Record<string, unknown>): string | null {
  for (const f of fields) {
    const v = values[f.id];
    if (f.required && !isAnswered(v)) return `${f.label} is needed.`;
    if (f.field_type === "number" && isAnswered(v) && !Number.isFinite(Number(String(v).replace(",", ".")))) return `${f.label} has to be a number.`;
  }
  return null;
}
/** The answers to send: only fields that were answered; numbers as numbers. */
export function answersPayload(fields: JobField[], values: Record<string, unknown>): Answers {
  const out: Answers = {};
  for (const f of fields) {
    const v = values[f.id];
    if (!isAnswered(v)) continue;
    out[f.id] = { l: f.label, t: f.field_type, v: f.field_type === "number" ? Number(String(v).replace(",", ".")) : v };
  }
  return out;
}

/** The values to show in the form for a job that was finished before: by field id, so a renamed field still lines up. */
export function valuesFromAnswers(answers: Answers | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, a] of Object.entries(answers ?? {})) if (a && typeof a === "object" && "v" in a) out[id] = a.v;
  return out;
}

/** A finished job as lines to read: label and the answer in words. Photos are listed apart. */
export function reportLines(answers: Answers | null | undefined): { id: string; label: string; text: string; photos: string[] }[] {
  return Object.entries(answers ?? {}).filter(([, a]) => a && typeof a === "object" && "v" in a && isAnswered(a.v)).map(([id, a]) => ({
    id, label: a.l, photos: a.t === "photo" && Array.isArray(a.v) ? (a.v as string[]) : [],
    text: a.t === "yesno" ? (a.v ? "Yes" : "No") : a.t === "photo" ? `${(a.v as unknown[]).length} photo${(a.v as unknown[]).length === 1 ? "" : "s"}` : String(a.v),
  }));
}

export type Suggested = { label: string; field_type: FieldType; options?: string[]; required?: boolean };
const PHOTO: Suggested = { label: "Photos of the finished work", field_type: "photo" };
/** A starting form for each kind of work. The owner adds them with one tap and changes anything. */
export const SUGGESTED: Record<string, Suggested[]> = {
  ac: [{ label: "Unit model and serial number", field_type: "text" }, { label: "Refrigerant pressure (PSI)", field_type: "number" }, { label: "Filter cleaned", field_type: "yesno" }, PHOTO],
  plumbing: [{ label: "What was the problem?", field_type: "text" }, { label: "Parts replaced", field_type: "text" }, { label: "Leak fixed", field_type: "yesno" }, PHOTO],
  pool: [{ label: "Free chlorine (ppm)", field_type: "number", required: true }, { label: "pH", field_type: "number", required: true }, { label: "Alkalinity (ppm)", field_type: "number" }, { label: "Stabilizer (ppm)", field_type: "number" },
    { label: "Water clarity", field_type: "choice", options: ["Clear", "Cloudy", "Green"] }, { label: "Chemicals added", field_type: "text" }, { label: "Photos", field_type: "photo" }],
  cleaning: [{ label: "All rooms done", field_type: "yesno" }, { label: "Anything missed or broken?", field_type: "text" }, PHOTO],
  painting: [{ label: "Colours used", field_type: "text" }, { label: "Coats", field_type: "number" }, { label: "Touch-ups needed", field_type: "yesno" }, { label: "Photos", field_type: "photo" }],
  handyman: [{ label: "What was done", field_type: "text" }, { label: "Parts used", field_type: "text" }, { label: "Photos", field_type: "photo" }],
  septic: [{ label: "Tank size (gallons)", field_type: "number" }, { label: "Gallons pumped", field_type: "number" }, { label: "Condition", field_type: "choice", options: ["Good", "Needs attention", "Needs repair"] }, { label: "Photos", field_type: "photo" }],
  garden: [{ label: "Areas done", field_type: "text" }, { label: "Green waste taken away", field_type: "yesno" }, { label: "Photos", field_type: "photo" }],
  other: [{ label: "What was done", field_type: "text" }, { label: "Photos", field_type: "photo" }],
};
/** The suggested fields that are not already on the form (by name). */
export const missingSuggested = (trade: string | null | undefined, have: JobField[]): Suggested[] => (SUGGESTED[trade ?? ""] ?? []).filter((s) => !have.some((f) => f.label.toLowerCase() === s.label.toLowerCase()));

/** Where a photo file lives: <business>/<job>/<name>.jpg. */
export const photoPath = (org: string, job: string, name: string) => `${org}/${job}/${name}.jpg`;
/** A photo scaled down so its longest side is at most `max` pixels (never enlarged). */
export function fitSize(w: number, h: number, max = 1280): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
