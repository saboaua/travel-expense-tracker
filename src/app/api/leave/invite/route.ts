import { NextResponse } from "next/server";
import { isUuid } from "@/lib/uuid";
import { getBrand } from "@/lib/brand-icon";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/telegram-notify";
import { dbError, leaveError, withLeaveUser } from "@/lib/leave/server";
import { isRole } from "@/lib/leave/permissions";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { proRate } from "@/lib/leave/allowance";
import { isIsoDate } from "@/lib/leave/days";
import { todayISO } from "@/lib/utils";
import { ensureToken, linkUrl } from "@/lib/leave/link/manage";
import { serviceDb } from "@/lib/leave/link/server";

export const dynamic = "force-dynamic";

type Body = { orgId?: unknown; email?: unknown; role?: unknown; roleId?: unknown; canApprove?: unknown; canExport?: unknown; approvesOwn?: unknown; onSchedule?: unknown; approverId?: unknown; start?: unknown; days?: unknown; carried?: unknown; firstName?: unknown; lastName?: unknown; companyNumber?: unknown };
const num = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 2) / 2 : null);

async function mail(to: string, org: string, by: string | null, origin: string) {
  const app = (await getBrand().then((b) => b.appName, () => null)) || "the app";
  const url = `${origin}/business/leave`;
  const text = `${by ? `${by} added you` : "You were added"} to ${org} for vacation and sick leave in ${app}. Sign in with this email address within 14 days to join: ${url}`;
  const html = `<p>${escapeHtml(by ? `${by} added you` : "You were added")} to <b>${escapeHtml(org)}</b> for vacation and sick leave in ${escapeHtml(app)}.</p><p>Sign in with this email address within 14 days to join: <a href="${escapeHtml(url).replace(/"/g, "&quot;")}">${escapeHtml(url)}</a></p>`;
  return sendEmail({ to, subject: `${app}: you were added to ${org}`, text, html });
}

/** Adds a person to a business, or sends their invite again. The database checks who may do it and how many places are left. */
export async function POST(request: Request) {
  return withLeaveUser(request, "invite", 60, async ({ supabase, userId }) => {
    const b = (await request.json().catch(() => null)) as (Body & { resend?: unknown; memberId?: unknown; access?: unknown }) | null;
    if (!b) return leaveError(null);
    const origin = new URL(request.url).origin;
    const { data: me } = await supabase.from("profiles").select("first_name, full_name").eq("id", userId).maybeSingle();
    const by = (me as { first_name?: string | null; full_name?: string | null } | null)?.first_name || (me as { full_name?: string | null } | null)?.full_name || null;

    if (b.resend) {
      if (!isUuid(b.memberId)) return leaveError("not_found");
      const { data: m } = await supabase.from("leave_members").select("email, org_id").eq("id", b.memberId).maybeSingle();
      if (!m) return leaveError("not_found");
      const r = await supabase.rpc("leave_resend_invite", { p_member: b.memberId });
      if (r.error) return dbError(r.error.message);
      const { data: o } = await supabase.from("leave_orgs").select("name").eq("id", (m as { org_id: string }).org_id).maybeSingle();
      const sent = await mail((m as { email: string }).email, (o as { name?: string } | null)?.name ?? "your business", by, origin);
      return NextResponse.json({ ok: true, emailed: sent.ok }, { headers: { "Cache-Control": "no-store" } });
    }

    const link = b.access === "link";
    if (link && b.role == null) b.role = "employee";
    if (!isUuid(b.orgId) || typeof b.email !== "string" || !isRole(b.role) || b.role === "owner" || (link && b.role !== "employee" && b.role !== "view")) return leaveError("bad_role");
    const start = isIsoDate(b.start) ? b.start : todayISO();
    const days = b.days == null ? null : num(b.days, 100);
    const carried = b.carried == null ? 0 : num(b.carried, 100);
    if ((b.days != null && days == null) || carried == null) return leaveError(null);
    const year = Number(start.slice(0, 4));
    const allowance = days == null ? null : proRate(days, start, year);
    const r = await supabase.rpc("leave_add_member", {
      p_org: b.orgId, p_email: b.email, p_role: b.role, p_can_approve: b.canApprove === true, p_can_export: b.canExport === true, p_approves_own: b.approvesOwn === true,
      p_on_schedule: b.onSchedule !== false, p_approver: isUuid(b.approverId) ? b.approverId : null, p_start: start, p_allowance: allowance, p_carried: carried, p_days_per_year: days,
      ...(link ? { p_access: "link" } : {}),
    });
    if (r.error) return dbError(r.error.message);
    // A custom role is given right after: it sets the built-in role and extras from the role itself
    let roleError: string | undefined;
    if (isUuid(b.roleId) && typeof r.data === "string") {
      const g = await supabase.rpc("leave_set_member_role", { p_member: r.data, p_role: b.roleId });
      if (g.error) roleError = `The person was added, but the role was not given: ${leaveMessage(leaveCode(g.error.message))}`;
    }
    // Name and company number go on right after the person is added; the person is added either way
    let personError: string | undefined;
    const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : "");
    const first = text(b.firstName), last = text(b.lastName), number = text(b.companyNumber).slice(0, 40);
    if ((first || last || number) && typeof r.data === "string") {
      const p = await supabase.rpc("leave_set_person", { p_member: r.data, p_first: first, p_last: last, p_number: number });
      if (p.error) personError = `The person was added, but the name and number were not saved: ${leaveMessage(leaveCode(p.error.message))}`;
    }
    // A link person has no account: they get a private link instead of an invite email (the owner sends it from People)
    if (link) {
      const db = serviceDb();
      const token = db && typeof r.data === "string" ? await ensureToken(db, r.data) : null;
      if (!token) return NextResponse.json({ ok: true, id: r.data, memberId: r.data, link: null, emailed: false, personError: personError ?? roleError }, { headers: { "Cache-Control": "no-store" } });
      return NextResponse.json({ ok: true, id: r.data, memberId: r.data, link: linkUrl(origin, token), emailed: false, personError: personError ?? roleError }, { headers: { "Cache-Control": "no-store" } });
    }
    const { data: o } = await supabase.from("leave_orgs").select("name").eq("id", b.orgId).maybeSingle();
    const sent = await mail(b.email.trim().toLowerCase(), (o as { name?: string } | null)?.name ?? "your business", by, origin);
    return NextResponse.json({ ok: true, id: r.data, emailed: sent.ok, personError: personError ?? roleError }, { headers: { "Cache-Control": "no-store" } });
  });
}
export const GET = () => NextResponse.json({ error: "bad_action" }, { status: 405 });
