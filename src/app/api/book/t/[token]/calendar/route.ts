import { jobInvite } from "@/lib/jobs/jobs";
import { typeOf } from "@/lib/jobs/trades";
import type { PublicStatus } from "@/lib/jobs/booking";
import { bookError, openBooking, tokenShape } from "@/lib/jobs/booking-server";

export const dynamic = "force-dynamic";

/** The calendar file (.ics) of a confirmed visit. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!tokenShape(token)) return bookError("not_found", 404);
  const ctx = await openBooking(request, "ics", 60);
  if (ctx instanceof Response) return ctx;
  const r = await ctx.db.rpc("booking_status", { p_token: token });
  const s = r.data as PublicStatus | null;
  if (r.error || !s) return bookError("not_found", 404);
  if (s.status !== "scheduled" && s.status !== "requested") return bookError("not_allowed", 403);
  const ics = jobInvite({ id: s.id, client_name: s.client_name, kind: s.kind, job_date: s.job_date, start_time: s.start_time, end_time: s.end_time, address: s.address, client_address: null, notes: s.notes }, { business: s.business.name, typeLabel: typeOf(s.business.trade, s.kind).label, timezone: s.business.timezone });
  return new Response(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="visit.ics"', "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" } });
}
