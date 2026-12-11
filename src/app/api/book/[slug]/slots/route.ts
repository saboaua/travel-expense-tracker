import { bookError, bookJson, dbCode, openBooking, slugShape, statusFor } from "@/lib/jobs/booking-server";

export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The open start times between two days (at most about two months). Only open times are sent. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(request.url);
  const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
  if (!slugShape(slug)) return bookError("not_found", 404);
  if (!DAY.test(from) || !DAY.test(to)) return bookError("bad_input", 400);
  const ctx = await openBooking(request, "slots", 240);
  if (ctx instanceof Response) return ctx;
  const r = await ctx.db.rpc("booking_slots", { p_slug: slug, p_from: from, p_to: to });
  if (r.error) { const c = dbCode(r.error.message); return bookError(c, statusFor(c)); }
  const rows = (r.data ?? []) as { slot_day: string; slot_start: string; slot_open: boolean }[];
  return bookJson({ slots: rows.filter((s) => s.slot_open).map((s) => ({ d: s.slot_day, t: s.slot_start.slice(0, 5) })) });
}
