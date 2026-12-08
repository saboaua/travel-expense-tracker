import { NextResponse } from "next/server";
import { getBrand } from "@/lib/brand-icon";
import { sendEmail } from "@/lib/email";
import { isUuid } from "@/lib/uuid";
import { leaveError, withLeaveUser } from "@/lib/leave/server";
import { ensureToken, linkUrl, replaceToken } from "@/lib/leave/link/manage";
import { linkEmail } from "@/lib/leave/link/email";
import { auditLink, serviceDb } from "@/lib/leave/link/server";

export const dynamic = "force-dynamic";

/** Owner / HR actions on a link person: send (same link, optionally emailed), replace (new link, old one dies), reset (forget the code). */
export async function POST(request: Request) {
  return withLeaveUser(request, "link", 120, async ({ supabase, userId }) => {
    const b = (await request.json().catch(() => null)) as { action?: unknown; orgId?: unknown; memberId?: unknown; email?: unknown } | null;
    if (!b || !isUuid(b.orgId) || !isUuid(b.memberId) || !["send", "replace", "reset"].includes(String(b.action))) return leaveError(null);
    const allowed = await supabase.rpc("leave_can_manage_link", { p_member: b.memberId });
    if (allowed.error || allowed.data !== true) return leaveError(allowed.error ? "setup" : "not_allowed", allowed.error ? 500 : 403);
    const db = serviceDb();
    if (!db) return leaveError(null, 500);
    const { data: m } = await db.from("leave_members").select("id, org_id, email, first_name").eq("id", b.memberId).eq("org_id", b.orgId).eq("access", "link").neq("status", "removed").maybeSingle();
    const member = m as { id: string; org_id: string; email: string; first_name: string | null } | null;
    if (!member) return leaveError("not_found");
    const ok = (extra: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...extra }, { headers: { "Cache-Control": "no-store" } });
    const origin = new URL(request.url).origin;

    if (b.action === "reset") {
      await ensureToken(db, member.id);
      const r = await db.rpc("leave_link_reset", { p_member: member.id });
      if (r.error) return leaveError(null, 500);
      await auditLink(db, member.org_id, userId, "RESET", member.id);
      return ok();
    }
    const token = b.action === "replace" ? await replaceToken(db, member.id) : await ensureToken(db, member.id);
    if (!token) return leaveError("link_key", 409);
    const link = linkUrl(origin, token);
    await auditLink(db, member.org_id, userId, b.action === "replace" ? "REPLACE" : "SEND", member.id);
    let emailed = false;
    if (b.email === true) {
      const [{ data: o }, app] = await Promise.all([db.from("leave_orgs").select("name").eq("id", member.org_id).maybeSingle(), getBrand().then((x) => x.appName, () => null)]);
      const mail = linkEmail((o as { name?: string } | null)?.name ?? "your business", member.first_name, link, app || "the app");
      emailed = (await sendEmail({ to: member.email, ...mail })).ok;
    }
    return ok({ link, emailed });
  });
}
export const GET = () => NextResponse.json({ error: "bad_action" }, { status: 405 });
