import type { SupabaseClient } from "@supabase/supabase-js";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/sharing-server";
import { serviceDb } from "@/lib/service-db";
import { clientIp } from "@/lib/leave/link/server";
import { linkJson } from "@/lib/leave/link/errors";
import { publicMessage } from "@/lib/jobs/booking";

const SLUG = /^[a-z0-9][a-z0-9-]{2,39}$/;
const TOKEN = /^[0-9a-f]{32}$/;
export const slugShape = (s: string) => SLUG.test(s);
export const tokenShape = (s: string) => TOKEN.test(s);

/** A public booking answer: same private headers as the other public links (no cache, no search engines). */
export const bookJson = (body: unknown, status = 200) => linkJson(body, { status });
export const bookError = (code: string, status: number) => bookJson({ error: publicMessage(code), code }, status);

/** Every public booking route starts here: same site for changes, a per-visitor limit, a database client. */
export async function openBooking(request: Request, key: string, limit: number, windowSec = 600): Promise<{ db: SupabaseClient; ip: string } | Response> {
  if (request.method !== "GET" && !sameOrigin(request)) return bookError("gone", 404);
  const ip = clientIp(request);
  if (!(await rateLimit(`book:${key}:ip:${ip}`, limit, windowSec))) return bookError("rate_limited", 429);
  const db = serviceDb();
  if (!db) return bookError("error", 500);
  return { db: db as unknown as SupabaseClient, ip };
}

/** The code the database raised (not_found, slot_taken, busy, bad_input...) from an error message. */
export const dbCode = (message: string | undefined): string => /not_found/.test(message ?? "") ? "not_found" : /slot_taken/.test(message ?? "") ? "slot_taken" : /busy/.test(message ?? "") ? "busy" : /bad_input|bad_dates/.test(message ?? "") ? "bad_input" : /not_allowed/.test(message ?? "") ? "not_allowed" : "error";
export const statusFor = (code: string) => (code === "not_found" ? 404 : code === "slot_taken" ? 409 : code === "busy" ? 429 : code === "bad_input" ? 400 : code === "not_allowed" ? 403 : 500);
