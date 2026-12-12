import { bookError, openBooking, tokenShape } from "@/lib/jobs/booking-server";

export const dynamic = "force-dynamic";

/** The business logo as a picture file, for the email. Only a finished job's report with Business Pro has one. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!tokenShape(token)) return bookError("not_found", 404);
  const ctx = await openBooking(request, "reportlogo", 300);
  if (ctx instanceof Response) return ctx;
  const r = await ctx.db.rpc("report_logo", { p_token: token });
  const m = typeof r.data === "string" ? /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(r.data) : null;
  if (r.error || !m) return bookError("not_found", 404);
  return new Response(Buffer.from(m[2], "base64"), { headers: { "Content-Type": m[1], "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" } });
}
