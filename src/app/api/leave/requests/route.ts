import { NextResponse } from "next/server";
import { getBrand } from "@/lib/brand-icon";
import { sendEmail } from "@/lib/email";
import { serviceClient } from "@/lib/push";
import { escapeHtml } from "@/lib/telegram-notify";
import { isDayPart, isIsoDate } from "@/lib/leave/days";
import { dbError, leaveError, withLeaveUser } from "@/lib/leave/server";
import { noticeRecipients, noticeText, type NoticeMember, type NoticeRuleRow } from "@/lib/leave/notices";

export const dynamic = "force-dynamic";

const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
type Body = { action?: unknown; orgId?: unknown; from?: unknown; fromPart?: unknown; to?: unknown; toPart?: unknown; note?: unknown; memberId?: unknown; requestId?: unknown; approve?: unknown };
type Req = { id: string; org_id: string; member_id: string; status: string };

/** Tells the right people by email, after the database has accepted the change. The text never carries dates or amounts. A failure here never undoes the request. */
async function notify(kind: "requested" | "approved" | "declined", req: Req, actorName: string, origin: string) {
  try {
    const svc = serviceClient();
    if (!svc) return;
    const [{ data: org }, { data: rules }, { data: members }] = await Promise.all([
      svc.from("leave_orgs").select("name, notify_email").eq("id", req.org_id).maybeSingle(),
      svc.from("leave_notify_rules").select("event, role, member_id").eq("org_id", req.org_id).limit(200),
      svc.from("leave_members").select("id, email, role, can_approve, status, approver_id, user_id").eq("org_id", req.org_id).limit(500),
    ]);
    const o = org as { name: string; notify_email: boolean } | null;
    if (!o?.notify_email) return;
    const list = (members ?? []) as NoticeMember[];
    const who = list.find((m) => m.id === req.member_id);
    const app = (await getBrand().then((b) => b.appName, () => null)) || "the app";
    const to = kind === "declined" ? (who && who.status === "joined" ? [who] : []) : noticeRecipients(kind === "requested" ? "vacation_requested" : "vacation_approved", (rules ?? []) as NoticeRuleRow[], list, req.member_id);
    const name = kind === "declined" ? actorName : who?.email.split("@")[0] ?? "A team member";
    const t = noticeText(kind, kind === "requested" || kind === "approved" ? name : actorName, o.name, app);
    const url = `${origin}/business/leave/${req.org_id}`;
    await Promise.all(to.map((m) => sendEmail({ to: m.email, subject: t.subject, text: `${t.text} ${url}`, html: `<p>${escapeHtml(t.text)}</p><p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>` })));
  } catch (e) { console.error("[leave notify]", e instanceof Error ? e.message : e); }
}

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
      if (!uuid(b.orgId) || !isIsoDate(b.from) || !isIsoDate(b.to) || !isDayPart(b.fromPart) || !isDayPart(b.toPart)) return leaveError("bad_dates");
      const r = await supabase.rpc("leave_submit_request", { p_org: b.orgId, p_from: b.from, p_fp: b.fromPart, p_to: b.to, p_tp: b.toPart, p_note: typeof b.note === "string" ? b.note.slice(0, 300) : null, p_member: uuid(b.memberId) ? b.memberId : null });
      if (r.error) return dbError(r.error.message);
      const req = await fetchReq(String(r.data));
      if (req) await notify(req.status === "pending" ? "requested" : "approved", req, actor, origin);
      return ok({ id: r.data, status: req?.status ?? "pending" });
    }
    if (b.action === "decide") {
      if (!uuid(b.requestId) || typeof b.approve !== "boolean") return leaveError("not_found");
      const r = await supabase.rpc("leave_decide_request", { p_request: b.requestId, p_approve: b.approve, p_note: typeof b.note === "string" ? b.note.slice(0, 300) : null });
      if (r.error) return dbError(r.error.message);
      const req = await fetchReq(b.requestId);
      if (req) await notify(b.approve ? "approved" : "declined", req, actor, origin);
      return ok();
    }
    if (b.action === "cancel") {
      if (!uuid(b.requestId)) return leaveError("not_found");
      const r = await supabase.rpc("leave_cancel_request", { p_request: b.requestId });
      if (r.error) return dbError(r.error.message);
      return ok();
    }
    return leaveError(null);
  });
}
