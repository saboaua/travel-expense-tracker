import { NextResponse } from "next/server";
import { isDayPart, isIsoDate } from "@/lib/leave/days";
import { dbError, leaveError, withLeaveUser } from "@/lib/leave/server";
import { notifyLeave } from "@/lib/leave/notify";

export const dynamic = "force-dynamic";

const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
type Body = { action?: unknown; orgId?: unknown; from?: unknown; fromPart?: unknown; to?: unknown; toPart?: unknown; note?: unknown; memberId?: unknown; sickId?: unknown; confirm?: unknown };
type Sick = { id: string; org_id: string; member_id: string; status: string };

/** Report sick, confirm or dismiss a report, or take one back. The database decides who may and keeps vacation days and the bonus right. */
export async function POST(request: Request) {
  return withLeaveUser(request, "sick", 120, async ({ supabase }) => {
    const b = (await request.json().catch(() => null)) as Body | null;
    if (!b) return leaveError(null);
    const origin = new URL(request.url).origin;
    const ok = (extra: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...extra }, { headers: { "Cache-Control": "no-store" } });
    const fetchSick = async (id: string) => ((await supabase.from("leave_sick").select("id, org_id, member_id, status").eq("id", id).maybeSingle()).data ?? null) as Sick | null;

    if (b.action === "report") {
      if (!uuid(b.orgId) || !isIsoDate(b.from) || !isIsoDate(b.to) || !isDayPart(b.fromPart) || !isDayPart(b.toPart)) return leaveError("bad_dates");
      const r = await supabase.rpc("leave_report_sick", { p_org: b.orgId, p_from: b.from, p_fp: b.fromPart, p_to: b.to, p_tp: b.toPart, p_note: typeof b.note === "string" ? b.note.slice(0, 300) : null, p_member: uuid(b.memberId) ? b.memberId : null });
      if (r.error) return dbError(r.error.message);
      const s = await fetchSick(String(r.data));
      if (s) await notifyLeave(s.status === "confirmed" ? "sick_confirmed" : "sick_reported", s.org_id, s.member_id, "", origin);
      return ok({ id: r.data, status: s?.status ?? "reported" });
    }
    if (b.action === "confirm") {
      if (!uuid(b.sickId) || typeof b.confirm !== "boolean") return leaveError("not_found");
      const r = await supabase.rpc("leave_confirm_sick", { p_sick: b.sickId, p_confirm: b.confirm });
      if (r.error) return dbError(r.error.message);
      const s = await fetchSick(b.sickId);
      if (s && b.confirm) await notifyLeave("sick_confirmed", s.org_id, s.member_id, "", origin);
      return ok();
    }
    if (b.action === "cancel") {
      if (!uuid(b.sickId)) return leaveError("not_found");
      const r = await supabase.rpc("leave_cancel_sick", { p_sick: b.sickId });
      if (r.error) return dbError(r.error.message);
      return ok();
    }
    return leaveError(null);
  });
}
