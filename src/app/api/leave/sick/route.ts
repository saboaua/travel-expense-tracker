import { NextResponse } from "next/server";
import { getBrand } from "@/lib/brand-icon";
import { sendEmail } from "@/lib/email";
import { serviceClient } from "@/lib/push";
import { escapeHtml } from "@/lib/telegram-notify";
import { isDayPart, isIsoDate } from "@/lib/leave/days";
import { dbError, leaveError, withLeaveUser } from "@/lib/leave/server";
import { noticeRecipients, noticeText, onlySickViewers, type NoticeMember, type NoticeRuleRow } from "@/lib/leave/notices";

export const dynamic = "force-dynamic";

const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
type Body = { action?: unknown; orgId?: unknown; from?: unknown; fromPart?: unknown; to?: unknown; toPart?: unknown; note?: unknown; memberId?: unknown; sickId?: unknown; confirm?: unknown };
type Sick = { id: string; org_id: string; member_id: string; status: string };

/** Tells the owner, HR and approvers the rules name. The text carries no dates or reasons; the details are inside the app. A failure here never undoes the report. */
async function notify(kind: "sick_reported" | "sick_confirmed", s: Sick, origin: string) {
  try {
    const svc = serviceClient();
    if (!svc) return;
    const [{ data: org }, { data: rules }, { data: members }] = await Promise.all([
      svc.from("leave_orgs").select("name, notify_email").eq("id", s.org_id).maybeSingle(),
      svc.from("leave_notify_rules").select("event, role, member_id").eq("org_id", s.org_id).limit(200),
      svc.from("leave_members").select("id, email, role, can_approve, status, approver_id, user_id").eq("org_id", s.org_id).limit(500),
    ]);
    const o = org as { name: string; notify_email: boolean } | null;
    if (!o?.notify_email) return;
    const list = (members ?? []) as NoticeMember[];
    const who = list.find((m) => m.id === s.member_id);
    const app = (await getBrand().then((b) => b.appName, () => null)) || "the app";
    const to = onlySickViewers(noticeRecipients(kind, (rules ?? []) as NoticeRuleRow[], list, s.member_id));
    const t = noticeText(kind, who?.email.split("@")[0] ?? "A team member", o.name, app);
    const url = `${origin}/business/leave/${s.org_id}`;
    await Promise.all(to.map((m) => sendEmail({ to: m.email, subject: t.subject, text: `${t.text} ${url}`, html: `<p>${escapeHtml(t.text)}</p><p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>` })));
  } catch (e) { console.error("[leave sick notify]", e instanceof Error ? e.message : e); }
}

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
      if (s) await notify(s.status === "confirmed" ? "sick_confirmed" : "sick_reported", s, origin);
      return ok({ id: r.data, status: s?.status ?? "reported" });
    }
    if (b.action === "confirm") {
      if (!uuid(b.sickId) || typeof b.confirm !== "boolean") return leaveError("not_found");
      const r = await supabase.rpc("leave_confirm_sick", { p_sick: b.sickId, p_confirm: b.confirm });
      if (r.error) return dbError(r.error.message);
      const s = await fetchSick(b.sickId);
      if (s && b.confirm) await notify("sick_confirmed", s, origin);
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
