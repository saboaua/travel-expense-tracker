import { bookableTypes, type PublicInfo } from "@/lib/jobs/booking";
import { bookError, bookJson, openBooking, slugShape } from "@/lib/jobs/booking-server";

export const dynamic = "force-dynamic";

/** What the public booking page shows: the business (name, logo, how to reach them) and what can be booked. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!slugShape(slug)) return bookError("not_found", 404);
  const ctx = await openBooking(request, "info", 120);
  if (ctx instanceof Response) return ctx;
  const r = await ctx.db.rpc("booking_info", { p_slug: slug });
  if (r.error) return bookError("error", 500);
  const i = r.data as (Omit<PublicInfo, "types"> & { trade: string | null }) | null;
  if (!i) return bookError("not_found", 404);
  const types = bookableTypes(i.trade, i.kinds);
  // No kind of work set (the owner cleared it): nothing to book yet
  if (types.length === 0) return bookError("not_found", 404);
  return bookJson({ ...i, types });
}
