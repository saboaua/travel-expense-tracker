import { NextResponse } from "next/server";
import { isUuid } from "@/lib/uuid";
import { isDayPart, isIsoDate } from "@/lib/leave/days";
import { dbError, leaveError, withLeaveUser } from "@/lib/leave/server";
import { notifyLeave } from "@/lib/leave/notify";

export const dynamic = "force-dynamic";

type Body = { action?: unknown; orgId?: unknown; from?: unknown; fromPart?: unknown; to?: unknown; toPart?: unknown; note?: unknown; memberId?: unknown; requestId?: unknown; approve?: unknown; approveNow?: unknown };
type Req = { id: string; org_id: string; member_id: string; status: string };

/** Ask for time off, answer a request, or cancel one. The database checks who may, counts the days and keeps the balance; this route only adds the notices. */
export async function POST(request: Request) {
  return withLeaveUser(request, "requests", 120, async ({ supabase, userId }) => {
    const b = (await request.json().catch(() => null)) as Body | null;
    if (!b) return leaveError(null);
    const origin = new URL(request.url).origin;
    const { data: me } = await supabase.from("profiles").select("first_name").eq("id", userId).maybeSingle();
    const actor = (me as { first_name?: string | null } | null)?.first_name || "Someone";
    const ok = (extra: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...extra }, { headers: { "Cache-Control": "no-store" } });
    const fetchReq = async (id: string) => ((await supabase.from("leave_requests").select("id, org_id, member_id, status").eq("id", id).maybeSingle()).data ?? null) as Req | null;

    if (b.action === "submit") {
      if (!isUuid(b.orgId) || !isIsoDate(b.from) || !isIsoDate(b.to) || !isDayPart(b.fromPart) || !isDayPart(b.toPart)) return leaveError("bad_dates");
      const r = await supabase.rpc("leave_submit_request", { p_org: b.orgId, p_from: b.from, p_fp: b.fromPart, p_to: b.to, p_tp: b.toPart, p_note: typeof b.note === "string" ? b.note.slice(0, 300) : null, p_member: isUuid(b.memberId) ? b.memberId : null, p_approve_now: b.approveNow === true });
      if (r.error) return dbError(r.error.message);
      const req = await fetchReq(String(r.data));
      if (req) await notifyLeave(req.status === "pending" ? "requested" : "approved", req.org_id, req.member_id, actor, origin, req.id);
      return ok({ id: r.data, status: req?.status ?? "pending" });
    }
    if (b.action === "decide") {
      if (!isUuid(b.requestId) || typeof b.approve !== "boolean") return leaveError("not_found");
      const r = await supabase.rpc("leave_decide_request", { p_request: b.requestId, p_approve: b.approve, p_note: typeof b.note === "string" ? b.note.slice(0, 300) : null });
      if (r.error) return dbError(r.error.message);
      const req = await fetchReq(b.requestId);
      if (req) await notifyLeave(b.approve ? "approved" : "declined", req.org_id, req.member_id, actor, origin, req.id);
      return ok();
    }
    if (b.action === "cancel") {
      if (!isUuid(b.requestId)) return leaveError("not_found");
      const r = await supabase.rpc("leave_cancel_request", { p_request: b.requestId });
      if (r.error) return dbError(r.error.message);
      return ok();
    }
    return leaveError(null);
  });
}
