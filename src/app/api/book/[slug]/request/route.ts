import { NextResponse } from "next/server";
import { getBrand } from "@/lib/brand-icon";
import { sendEmail } from "@/lib/email";
import { serviceClient } from "@/lib/push";
import { escapeHtml } from "@/lib/telegram-notify";
import { rateLimit } from "@/lib/rate-limit";
import { validateRequest, type RequestInput } from "@/lib/jobs/booking";
import { bookError, bookJson, dbCode, openBooking, slugShape, statusFor } from "@/lib/jobs/booking-server";

export const dynamic = "force-dynamic";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** A client's request. It waits for the business to confirm; nothing is booked yet. */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!slugShape(slug)) return bookError("not_found", 404);
  const ctx = await openBooking(request, "request", 12, 3600);
  if (ctx instanceof Response) return ctx;
  if (!(await rateLimit(`book:request:slug:${slug}`, 200, 3600))) return bookError("busy", 429);
  // A request is a few hundred characters: refuse anything much bigger before reading it
  if (Number(request.headers.get("content-length") ?? 0) > 8000) return bookError("bad_input", 413);
  let b: Record<string, unknown>;
  try { b = (await request.json()) as Record<string, unknown>; } catch { return bookError("bad_input", 400); }
  // A hidden field only a script fills in: pretend it worked
  if (typeof b.website === "string" && b.website.trim()) return bookJson({ ok: true, token: "0".repeat(32) });
  const v: RequestInput = { name: str(b.name, 120), phone: str(b.phone, 30), email: str(b.email, 160), address: str(b.address, 200), notes: str(b.notes, 500), kind: str(b.kind, 40), day: str(b.day, 10), time: str(b.time, 8) };
  const bad = validateRequest(v);
  if (bad) return NextResponse.json({ error: bad, code: "bad_input" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const r = await ctx.db.rpc("booking_request", { p_slug: slug, p_name: v.name, p_phone: v.phone, p_email: v.email || null, p_address: v.address, p_kind: v.kind, p_date: v.day, p_time: v.time.slice(0, 5), p_notes: v.notes || null });
  if (r.error) { const c = dbCode(r.error.message); return bookError(c, statusFor(c)); }
  void tellOwners(slug, new URL(request.url).origin);
  return bookJson({ ok: true, token: r.data as string });
}

/** A short email to the owner and HR. It says only that a request is waiting: no client details travel by email. Never undoes the request. */
async function tellOwners(slug: string, origin: string): Promise<void> {
  try {
    const svc = serviceClient();
    if (!svc) return;
    const { data: b } = await svc.from("job_booking").select("org_id").eq("slug", slug).maybeSingle();
    const orgId = (b as { org_id?: string } | null)?.org_id;
    if (!orgId) return;
    const [{ data: org }, { data: members }] = await Promise.all([
      svc.from("leave_orgs").select("name, notify_email").eq("id", orgId).maybeSingle(),
      svc.from("leave_members").select("email, role, status").eq("org_id", orgId).in("role", ["owner", "hr"]).eq("status", "joined").limit(20),
    ]);
    const o = org as { name: string; notify_email: boolean } | null;
    if (!o || !o.notify_email) return;
    const app = (await getBrand().then((x) => x.appName, () => null)) || "the app";
    const url = `${origin}/business/leave/${orgId}`;
    const subject = `New booking request for ${o.name}`;
    const text = `A client asked for a time with ${o.name}. Open ${app} to confirm or decline it: ${url}`;
    await Promise.all(((members ?? []) as { email: string }[]).map((m) => sendEmail({ to: m.email, subject, text, html: `<p>${escapeHtml(text.replace(url, ""))}</p><p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>` })));
  } catch (e) { console.error("[booking notify]", e instanceof Error ? e.message : e); }
}
