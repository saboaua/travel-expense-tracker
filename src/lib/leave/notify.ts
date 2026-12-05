import { getBrand } from "@/lib/brand-icon";
import { sendEmail } from "@/lib/email";
import { sendPush, serviceClient } from "@/lib/push";
import { escapeHtml } from "@/lib/telegram-notify";
import { noticeRecipients, noticeText, onlySickViewers, type NoticeKind, type NoticeMember, type NoticeRuleRow } from "@/lib/leave/notices";

const EVENT = { requested: "vacation_requested", approved: "vacation_approved", sick_reported: "sick_reported", sick_confirmed: "sick_confirmed" } as const;

/**
 * Tells the right people, by email and by phone alert, as the business chose. The text carries no dates, amounts or reasons; sick leave goes only to the owner, HR and approvers.
 * Runs after the database accepted the change, and a failure here never undoes it.
 */
export async function notifyLeave(kind: NoticeKind, orgId: string, memberId: string, actorName: string, origin: string): Promise<void> {
  try {
    const svc = serviceClient();
    if (!svc) return;
    const [{ data: org }, { data: rules }, { data: members }] = await Promise.all([
      svc.from("leave_orgs").select("name, notify_email, notify_push").eq("id", orgId).maybeSingle(),
      svc.from("leave_notify_rules").select("event, role, member_id").eq("org_id", orgId).limit(200),
      svc.from("leave_members").select("id, email, role, can_approve, status, approver_id, user_id").eq("org_id", orgId).limit(500),
    ]);
    const o = org as { name: string; notify_email: boolean; notify_push: boolean } | null;
    if (!o || (!o.notify_email && !o.notify_push)) return;
    const list = (members ?? []) as NoticeMember[];
    const who = list.find((m) => m.id === memberId);
    let to: NoticeMember[];
    if (kind === "declined") to = who && who.status === "joined" ? [who] : [];
    else { to = noticeRecipients(EVENT[kind], (rules ?? []) as NoticeRuleRow[], list, memberId); if (kind.startsWith("sick")) to = onlySickViewers(to); }
    if (to.length === 0) return;
    const app = (await getBrand().then((b) => b.appName, () => null)) || "the app";
    const about = kind === "declined" ? actorName : who?.email.split("@")[0] ?? "A team member";
    const t = noticeText(kind, about, o.name, app);
    const url = `${origin}/business/leave/${orgId}`;
    await Promise.all(to.flatMap((m) => [
      o.notify_email ? sendEmail({ to: m.email, subject: t.subject, text: `${t.text} ${url}`, html: `<p>${escapeHtml(t.text)}</p><p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>` }) : Promise.resolve(),
      o.notify_push && m.user_id ? sendPush(m.user_id, "leave", "leave", { item: kind }) : Promise.resolve(),
    ]));
  } catch (e) { console.error("[leave notify]", e instanceof Error ? e.message : e); }
}
