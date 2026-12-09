/** Who is told about a request, from the business's notice rules. Pure, so the route and the tests share it. Notices never carry dates or amounts. */
import type { Role } from "@/lib/leave/permissions";

export type NoticeEvent = "vacation_requested" | "vacation_approved" | "sick_reported" | "sick_confirmed";
export type NoticeMember = { id: string; email: string; role: Role; can_approve: boolean; status: string; approver_id: string | null; user_id: string | null };
export type NoticeRuleRow = { event: string; role: "approver" | "hr" | "owner" | null; member_id: string | null };

/**
 * People who hear about an event for one person. A role rule reaches that role: "approver" means the person's own approver, or every approver when
 * nobody is assigned. Named people are added on top. The person themselves is never told about their own request here, and each person once.
 */
export function noticeRecipients(event: NoticeEvent, rules: readonly NoticeRuleRow[], members: readonly NoticeMember[], aboutMemberId: string): NoticeMember[] {
  const about = members.find((m) => m.id === aboutMemberId);
  const live = members.filter((m) => m.status === "joined" && m.id !== aboutMemberId);
  const out = new Map<string, NoticeMember>();
  for (const r of rules.filter((x) => x.event === event)) {
    if (r.member_id) { const m = live.find((x) => x.id === r.member_id); if (m) out.set(m.id, m); continue; }
    if (r.role === "owner" || r.role === "hr") live.filter((m) => m.role === r.role).forEach((m) => out.set(m.id, m));
    if (r.role === "approver") {
      const assigned = about?.approver_id ? live.filter((m) => m.id === about.approver_id) : [];
      (assigned.length ? assigned : live.filter((m) => m.role === "approver" || (m.role !== "view" && m.can_approve))).forEach((m) => out.set(m.id, m));
    }
  }
  return [...out.values()];
}

export type NoticeKind = "requested" | "approved" | "declined" | "edited" | "retracted" | "move_requested" | "moved" | "sick_reported" | "sick_confirmed";
/** Sick leave detail goes only to the owner, HR and approvers, whoever the rules name. */
export const onlySickViewers = (people: NoticeMember[]) => people.filter((m) => m.role === "owner" || m.role === "hr" || m.role === "approver");

/** The words of a notice. No dates, no amounts: the details are inside the app, for people allowed to see them. */
export function noticeText(kind: NoticeKind, who: string, org: string, app: string): { subject: string; text: string } {
  const text = kind === "requested" ? `${who} asked for time off in ${org}. Open ${app} to answer it.`
    : kind === "approved" ? `${who}'s time off in ${org} was approved. Open ${app} to see it.`
    : kind === "edited" ? `${who} changed a request for time off in ${org}. Open ${app} to answer it.`
    : kind === "move_requested" ? `${who} asked to move approved time off in ${org}. Open ${app} to answer it. The old days stay booked until you do.`
    : kind === "moved" ? `${who}'s approved time off in ${org} was moved to other days. Open ${app} to see it.`
    : kind === "retracted" ? `${who}'s approved time off in ${org} was retracted. Open ${app} to see it.`
    : kind === "sick_reported" ? `${who} reported sick in ${org}. Open ${app} to confirm it.`
    : kind === "sick_confirmed" ? `${who}'s sick leave in ${org} was confirmed. Open ${app} to see it.`
    : `Your request for time off in ${org} was declined. Open ${app} to see the reason.`;
  const subject = kind === "requested" ? `${org}: a request is waiting` : kind === "approved" ? `${org}: time off approved`
    : kind === "edited" ? `${org}: a request changed` : kind === "move_requested" ? `${org}: a move is waiting` : kind === "moved" ? `${org}: time off moved` : kind === "retracted" ? `${org}: time off retracted`
    : kind === "sick_reported" ? `${org}: someone reported sick` : kind === "sick_confirmed" ? `${org}: sick leave confirmed` : `${org}: request declined`;
  return { subject, text };
}
