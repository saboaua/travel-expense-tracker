/** Jobs for clients: checks, the status words, the client limit, and the calendar file for a job. Pure functions, unit-tested. */
import { FREE_CLIENTS } from "@/lib/leave/plan";

export type JobStatus = "requested" | "scheduled" | "done" | "cancelled";
export const STATUS_LABEL: Record<JobStatus, string> = { requested: "Requested", scheduled: "Scheduled", done: "Done", cancelled: "Cancelled" };
export type JobClient = { id: string; org_id: string; name: string; phone: string | null; email: string | null; address: string | null; notes: string | null; archived: boolean };
export const CLIENT_COLS = "id, org_id, name, phone, email, address, notes, archived";
export type Job = { id: string; client_id: string; client_name: string; client_phone: string | null; client_email: string | null; client_address: string | null; kind: string; job_date: string; start_time: string; end_time: string; address: string | null; notes: string | null; status: JobStatus; member_id: string | null; who: string | null; /** where it came from: the owner typed it, or the client sent it from the booking link */ source?: "owner" | "link"; /** the private code of a requested job (managers only) */ request_token?: string | null; /** when the field person tapped Start, and when the job was finished */ started_at?: string | null; done_at?: string | null; /** the pool, unit or tank this job is about */ asset_id?: string | null };

export type ClientInput = { name: string; phone: string; email: string; address: string; notes: string };
const clean = (v: string) => v.trim();
export function validateClient(v: ClientInput): string | null {
  if (!clean(v.name)) return "Enter the client's name.";
  if (clean(v.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(v.email))) return "That email address does not look right.";
  if (clean(v.phone) && clean(v.phone).replace(/\D/g, "").length < 6) return "That phone number looks too short.";
  return null;
}
export const clientRow = (v: ClientInput) => ({ name: clean(v.name), phone: clean(v.phone) || null, email: clean(v.email) || null, address: clean(v.address) || null, notes: clean(v.notes) || null });

export type JobInput = { client_id: string; kind: string; job_date: string; start_time: string; end_time: string; member_id: string; address: string; notes: string };
export function validateJob(v: JobInput): string | null {
  if (!v.client_id) return "Choose a client, or add a new one.";
  if (!v.kind) return "Choose the type of request.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.job_date)) return "Choose the day.";
  if (!v.start_time || !v.end_time) return "Choose when it starts.";
  if (v.end_time <= v.start_time) return "The job has to end after it starts.";
  return null;
}
export const jobRow = (v: JobInput) => ({ client_id: v.client_id, kind: v.kind, job_date: v.job_date, start_time: v.start_time, end_time: v.end_time, assigned_member_id: v.member_id || null, address: clean(v.address) || null, notes: clean(v.notes) || null });

/** The end time for a start and a length in minutes; a job never runs past midnight (it ends at 23:59). */
export function endAfter(start: string, minutes: number): string {
  const [h, m] = start.split(":").map(Number);
  const t = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}
export const minutesBetween = (start: string, end: string) => { const [a, b] = [start, end].map((x) => { const [h, m] = x.split(":").map(Number); return h * 60 + m; }); return b - a; };

/** What a free business has left: clients it can still add, and whether it has reached the limit. Business Pro has no limit. */
export function clientRoom(active: number, unlimited: boolean): { left: number | null; full: boolean } {
  if (unlimited) return { left: null, full: false };
  const left = Math.max(0, FREE_CLIENTS - active);
  return { left, full: left === 0 };
}

const ics = (t: string) => t.replace(/[\\;,]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");
const stamp = (date: string, time: string) => `${date.replace(/-/g, "")}T${time.slice(0, 5).replace(":", "")}00`;
/** A calendar invite (.ics) for a job, in the business's time zone, that opens in any phone calendar. */
export function jobInvite(j: Pick<Job, "id" | "client_name" | "kind" | "job_date" | "start_time" | "end_time" | "address" | "client_address" | "notes">, o: { business: string; typeLabel: string; timezone: string; now?: Date }): string {
  const now = (o.now ?? new Date()).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const where = j.address || j.client_address || "";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Vifolio//Jobs//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${j.id}@vifolio`, `DTSTAMP:${now}`,
    `DTSTART;TZID=${o.timezone}:${stamp(j.job_date, j.start_time)}`, `DTEND;TZID=${o.timezone}:${stamp(j.job_date, j.end_time)}`,
    `SUMMARY:${ics(`${o.typeLabel} - ${o.business}`)}`,
    ...(where ? [`LOCATION:${ics(where)}`] : []),
    ...(j.notes ? [`DESCRIPTION:${ics(j.notes)}`] : []),
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${ics(`${o.typeLabel} - ${o.business}`)}`, "TRIGGER:-PT1H", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

/** The message to the client on WhatsApp about their visit. */
export function visitMessage(j: Pick<Job, "client_name" | "job_date" | "start_time" | "end_time" | "address" | "client_address">, o: { business: string; typeLabel: string; dateText: string }): string {
  const where = j.address || j.client_address;
  return `Hello ${j.client_name.split(" ")[0]}, this is ${o.business}. Your ${o.typeLabel.toLowerCase()} is booked for ${o.dateText} at ${j.start_time.slice(0, 5)}${where ? ` at ${where}` : ""}. Reply here if you need to change it.`;
}
/** wa.me link for a phone number (digits only). Without a number it opens WhatsApp to choose a chat. */
export const whatsappLink = (phone: string | null | undefined, text: string) => `https://wa.me/${(phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

export function jobsMessage(raw?: string | null): string {
  if (!raw) return "Something went wrong. Check your connection and try again.";
  if (/client_limit/.test(raw)) return `The free plan holds ${FREE_CLIENTS} clients. Archive a client you no longer need, or upgrade to Business Pro for no limit.`;
  if (/not_allowed|row-level security|permission denied/i.test(raw)) return "Only owners, HR and approvers can change jobs and clients.";
  if (/violates foreign key/i.test(raw)) return "This client has jobs. Archive the client instead of deleting.";
  if (/field_required/.test(raw)) return "Fill in the fields marked required.";
  if (/job_plans|jobs_plan_/.test(raw)) return "Repeating visits are not set up yet. Ask the owner to run supabase/migration_jobs_9.sql in the Supabase SQL Editor.";
  if (/too_many_assets/.test(raw)) return "A client can have up to 30 of these. Archive one you no longer service.";
  if (/job_assets|asset_id|jobs_asset_of/.test(raw)) return "This part is not set up yet. Ask the owner to run supabase/migration_jobs_8.sql in the Supabase SQL Editor.";
  if (/job_cancelled/.test(raw)) return "This job was cancelled.";
  if (/job_not_open/.test(raw)) return "Only a booked job can be started.";
  if (/jobs_start|started_at/.test(raw)) return "Starting jobs is not set up yet. Ask the owner to run supabase/migration_jobs_7.sql in the Supabase SQL Editor.";
  if (/bad_answers/.test(raw)) return "Those answers could not be saved. Remove the photos and add them again.";
  if (/plan_feature/.test(raw)) return "The booking link is part of Business Pro.";
  if (/slug_taken/.test(raw)) return "That link name is taken. Try another.";
  if (/bad_slug/.test(raw)) return "Use 3 to 40 letters, numbers or dashes for the link name.";
  if (/bad_hours/.test(raw)) return "Opening time has to be before closing time.";
  if (/booking_save|job_booking/.test(raw)) return "The booking link is not set up yet. Ask the owner to run supabase/migration_jobs_3.sql.";
  if (/jobs_list|job_clients|jobs_set_trade|schema cache|does not exist/i.test(raw)) return "Jobs are not set up yet. Ask the owner to run supabase/migration_jobs_1.sql.";
  return "Could not save. Check your connection and try again.";
}

/** Owners, HR and approvers keep the jobs and clients; everyone else sees the jobs given to them. */
export const canManageJobs = (role: string | undefined) => role === "owner" || role === "hr" || role === "approver";
export const DURATIONS = [30, 60, 90, 120, 180, 240, 360, 480] as const;
export const durationText = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`);

/** A Google Maps link that opens directions to the address, in the Maps app on a phone. Empty when there is no address. */
export const mapsLink = (address: string | null | undefined) => (address && address.trim() ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address.trim())}` : "");
/** A link that starts a phone call. Empty when the number has too few digits. */
export const telLink = (phone: string | null | undefined) => { const n = (phone ?? "").replace(/[^\d+]/g, ""); return n.replace(/\D/g, "").length >= 6 ? `tel:${n}` : ""; };
/** Minutes between the start tap and the finish, or null when the job was not started or the times do not make sense (over a day, or backwards). */
export function workedMinutes(startedAt: string | null | undefined, doneAt: string | null | undefined): number | null {
  if (!startedAt || !doneAt) return null;
  const m = Math.round((new Date(doneAt).getTime() - new Date(startedAt).getTime()) / 60000);
  return Number.isFinite(m) && m >= 0 && m <= 24 * 60 ? m : null;
}
