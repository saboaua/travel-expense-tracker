import { bookError, bookJson, dbCode, openBooking, statusFor, tokenShape } from "@/lib/jobs/booking-server";

export const dynamic = "force-dynamic";

/** Where a client's request stands. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!tokenShape(token)) return bookError("not_found", 404);
  const ctx = await openBooking(request, "track", 120);
  if (ctx instanceof Response) return ctx;
  const r = await ctx.db.rpc("booking_status", { p_token: token });
  if (r.error) return bookError("error", 500);
  if (!r.data) return bookError("not_found", 404);
  return bookJson(r.data);
}

/** The client takes the request back. */
export async function DELETE(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!tokenShape(token)) return bookError("not_found", 404);
  const ctx = await openBooking(request, "cancel", 20);
  if (ctx instanceof Response) return ctx;
  const r = await ctx.db.rpc("booking_cancel", { p_token: token });
  if (r.error) { const c = dbCode(r.error.message); return bookError(c, statusFor(c)); }
  return bookJson({ ok: true });
}
