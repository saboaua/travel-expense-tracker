/** The client booking link: settings checks, what the public page shows, the words for answers, and the messages. Pure functions, unit-tested. */
import { tradeOf, type JobType } from "@/lib/jobs/trades";

export type BookingSettings = { enabled: boolean; slug: string; work_days: number[]; open_time: string; close_time: string; slot_minutes: number; capacity: number; min_notice_days: number; horizon_days: number; kinds: string[]; intro: string };
export const BOOKING_DEFAULTS: BookingSettings = { enabled: false, slug: "", work_days: [1, 2, 3, 4, 5], open_time: "08:00", close_time: "16:00", slot_minutes: 120, capacity: 1, min_notice_days: 1, horizon_days: 60, kinds: [], intro: "" };
export const BOOKING_COLS = "org_id, enabled, slug, work_days, open_time, close_time, slot_minutes, capacity, min_notice_days, horizon_days, kinds, intro";
export const SLOT_LENGTHS = [30, 60, 90, 120, 180, 240, 360, 480] as const;
export const WEEKDAYS: readonly { n: number; short: string; long: string }[] = [
  { n: 1, short: "Mon", long: "Monday" }, { n: 2, short: "Tue", long: "Tuesday" }, { n: 3, short: "Wed", long: "Wednesday" }, { n: 4, short: "Thu", long: "Thursday" },
  { n: 5, short: "Fri", long: "Friday" }, { n: 6, short: "Sat", long: "Saturday" }, { n: 7, short: "Sun", long: "Sunday" },
];

/** A settings row from the database (times come back as 08:00:00) shaped for the form. */
export function settingsFrom(row: Partial<Record<keyof BookingSettings, unknown>> | null | undefined): BookingSettings {
  if (!row) return { ...BOOKING_DEFAULTS };
  const t = (v: unknown, d: string) => (typeof v === "string" && /^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : d);
  return {
    enabled: row.enabled === true, slug: typeof row.slug === "string" ? row.slug : "",
    work_days: Array.isArray(row.work_days) ? (row.work_days as number[]).slice().sort() : BOOKING_DEFAULTS.work_days,
    open_time: t(row.open_time, "08:00"), close_time: t(row.close_time, "16:00"),
    slot_minutes: Number(row.slot_minutes) || 120, capacity: Number(row.capacity) || 1, min_notice_days: Number(row.min_notice_days ?? 1), horizon_days: Number(row.horizon_days) || 60,
    kinds: Array.isArray(row.kinds) ? (row.kinds as string[]) : [], intro: typeof row.intro === "string" ? row.intro : "",
  };
}

/** A link name from a business name: lowercase words joined by dashes, at most 40 characters. */
export function slugify(name: string): string {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return base.length >= 3 ? base : "";
}
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,39}$/;

export function validateSettings(v: BookingSettings): string | null {
  if (v.enabled && !SLUG_RE.test(v.slug)) return "Choose a link name of 3 to 40 letters, numbers or dashes.";
  if (v.slug && !SLUG_RE.test(v.slug)) return "Use 3 to 40 letters, numbers or dashes for the link name.";
  if (v.work_days.length === 0) return "Choose at least one day you take jobs.";
  if (v.open_time >= v.close_time) return "Opening time has to be before closing time.";
  if (minutesOf(v.close_time) - minutesOf(v.open_time) < v.slot_minutes) return "The visit is longer than your opening hours.";
  if (v.intro.length > 300) return "The welcome note can be up to 300 characters.";
  return null;
}
const minutesOf = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

/** How many start times a day the settings give. */
export const slotsPerDay = (v: Pick<BookingSettings, "open_time" | "close_time" | "slot_minutes">) => {
  const span = minutesOf(v.close_time) - minutesOf(v.open_time);
  return span < v.slot_minutes ? 0 : Math.floor((span - v.slot_minutes) / v.slot_minutes) + 1;
};

export const bookingUrl = (origin: string, slug: string) => `${origin.replace(/\/$/, "")}/book/${slug}`;
export const trackingUrl = (origin: string, token: string) => `${origin.replace(/\/$/, "")}/book/t/${token}`;

/** What the public page shows about a business. Never people, never amounts. */
export type PublicInfo = { name: string; logo: string | null; phone: string | null; email: string | null; address: string | null; trade: string | null; timezone: string; today: string; kinds: string[]; intro: string | null; work_days: number[]; slot_minutes: number; min_notice_days: number; horizon_days: number; types: JobType[] };
export type PublicSlot = { d: string; t: string };
/** The job types a client may pick: the trade's types, narrowed to the ones the owner offers (none chosen, or none left after a change of trade = all). */
export function bookableTypes(trade: string | null | undefined, kinds: readonly string[]): JobType[] {
  const all = tradeOf(trade)?.types ?? [];
  const chosen = all.filter((t) => kinds.includes(t.id));
  // None left after the owner changed the kind of work: offer all of the new ones
  return kinds.length === 0 || chosen.length === 0 ? [...all] : chosen;
}

export type PublicStatus = { status: "requested" | "scheduled" | "done" | "cancelled"; kind: string; job_date: string; start_time: string; end_time: string; address: string | null; notes: string | null; client_name: string; today: string; id: string; business: { name: string; logo: string | null; phone: string | null; email: string | null; address: string | null; trade: string | null; timezone: string } };
/** What the client reads for each stage of the request. */
export const TRACK_WORDS: Record<PublicStatus["status"], { title: string; text: (b: string) => string }> = {
  requested: { title: "Request sent", text: (b) => `${b} will confirm this time soon. You can come back to this page any time to see where it stands.` },
  scheduled: { title: "Confirmed", text: (b) => `${b} is coming at the time below.` },
  done: { title: "Done", text: (b) => `${b} finished this visit. Thank you.` },
  cancelled: { title: "Cancelled", text: (b) => `This visit is cancelled. You can send ${b} a new request.` },
};

export type RequestInput = { name: string; phone: string; email: string; address: string; notes: string; kind: string; day: string; time: string };
export function validateRequest(v: RequestInput): string | null {
  if (!v.kind) return "Choose what you need.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.day) || !/^\d{2}:\d{2}/.test(v.time)) return "Choose a day and a time.";
  if (!v.name.trim()) return "Enter your name.";
  if (v.phone.replace(/\D/g, "").length < 6) return "Enter a phone number we can reach you on.";
  if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) return "That email address does not look right.";
  if (!v.address.trim()) return "Enter the address of the visit.";
  if (v.notes.length > 500) return "Notes can be up to 500 characters.";
  return null;
}

/** What the client reads when the server turned the request down. */
export function publicMessage(code: string | null | undefined): string {
  switch (code) {
    case "slot_taken": return "Someone just took that time. Choose another.";
    case "busy": return "There are too many requests right now. Please call the business instead.";
    case "bad_input": return "Check the details and try again.";
    case "not_found": case "gone": return "This booking page is not available.";
    case "rate_limited": return "Too many tries. Please wait a few minutes.";
    case "not_allowed": return "This visit can no longer be changed here. Please call the business.";
    default: return "That did not work. Try again.";
  }
}

/** The message the owner sends to the client (WhatsApp) when they confirm: the time and the tracking link. */
export function confirmMessage(o: { client: string; business: string; typeLabel: string; dateText: string; time: string; link: string }): string {
  return `Hello ${o.client.split(" ")[0]}, this is ${o.business}. Your ${o.typeLabel.toLowerCase()} is confirmed for ${o.dateText} at ${o.time}. See it or change it here: ${o.link}`;
}
export function declineMessage(o: { client: string; business: string; link: string }): string {
  return `Hello ${o.client.split(" ")[0]}, this is ${o.business}. We cannot do the time you asked for. Please choose another time here: ${o.link}`;
}
/** The text for sharing the booking link itself. */
export const shareMessage = (business: string, link: string) => `Book ${business} online: ${link}`;

/** A month's cells for a calendar, Monday first: the days of that month with blanks before the first one. */
export function monthCells(year: number, month0: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month0, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${year}-${pad(month0 + 1)}-${pad(i + 1)}`)];
}

/** "Tuesday, March 4" for a day (2026-03-04). */
export const dayText = (d: string, long = true) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: long ? "long" : "short", month: long ? "long" : "short", day: "numeric", timeZone: "UTC" });
export const monthTitle = (year: number, month0: number) => new Date(Date.UTC(year, month0, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
