import { bookError, bookJson, openBooking, tokenShape } from "@/lib/jobs/booking-server";
import { reportPhotoPaths, type PublicReport } from "@/lib/jobs/report";

export const dynamic = "force-dynamic";

/** What the client's report page shows, with the photos as links that work for an hour. The private code in the address is the only key. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!tokenShape(token)) return bookError("not_found", 404);
  const ctx = await openBooking(request, "report", 120);
  if (ctx instanceof Response) return ctx;
  const r = await ctx.db.rpc("report_public", { p_token: token });
  if (r.error) return bookError("error", 500);
  if (!r.data) return bookError("not_found", 404);
  const rep = r.data as PublicReport;
  const photos: string[] = [];
  const paths = reportPhotoPaths(rep.answers);
  if (paths.length) {
    const s = await ctx.db.storage.from("job-photos").createSignedUrls(paths, 3600);
    for (const x of s.data ?? []) if (x.signedUrl) photos.push(x.signedUrl);
  }
  return bookJson({ ...rep, photos });
}
