import { getBrand } from "@/lib/brand-icon";
import { sendEmail } from "@/lib/email";
import { sendPush, serviceClient } from "@/lib/push";
import { escapeHtml } from "@/lib/telegram-notify";
import { decisionEmail, retractEmail } from "@/lib/leave/link/email";
import { decryptToken } from "@/lib/leave/link/crypto";
import { rangeText } from "@/lib/leave/format";
import { noticeRecipients, noticeText, onlySickViewers, type NoticeKind, type NoticeMember, type NoticeRuleRow } from "@/lib/leave/notices";

// A changed, retracted or moved request tells the people who hear about new requests (a move reuses the request / approval events: no new rule events)
const EVENT = { requested: "vacation_requested", edited: "vacation_requested", retracted: "vacation_requested", move_requested: "vacation_requested", moved: "vacation_approved", approved: "vacation_approved", sick_reported: "sick_reported", sick_confirmed: "sick_confirmed" } as const;

/**
 * Tells the right people, by email and by phone alert, as the business chose. The text carries no dates, amounts or reasons; sick leave goes only to the owner, HR and approvers.
 * Runs after the database accepted the change, and a failure here never undoes it.
 */
export async function notifyLeave(kind: NoticeKind, orgId: string, memberId: string, actorName: string, origin: string, requestId?: string, opts: { byStaff?: boolean } = {}): Promise<void> {
  try {
    const svc = serviceClient();
    if (!svc) return;
    const [{ data: org }, { data: rules }, { data: members }] = await Promise.all([
      svc.from("leave_orgs").select("name, notify_email, notify_push").eq("id", orgId).maybeSingle(),
      svc.from("leave_notify_rules").select("event, role, member_id").eq("org_id", orgId).limit(200),
      svc.from("leave_members").select("id, email, role, can_approve, status, approver_id, user_id, access, first_name").eq("org_id", orgId).limit(500),
    ]);
    const o = org as { name: string; notify_email: boolean; notify_push: boolean } | null;
    if (!o) return;
    const list = (members ?? []) as (NoticeMember & { access?: string; first_name?: string | null })[];
    const who = list.find((m) => m.id === memberId);
    // A person on a private link has no app alerts: their answer is always emailed (it is about their own request, so it carries the dates)
    const linkAnswer = who?.access === "link" && (kind === "approved" || kind === "declined" || kind === "moved");
    if (linkAnswer && who && requestId) await mailLinkAnswer(svc, who, o.name, requestId, list, origin);
    // HR or the owner retracted a link person's approved time off: they are emailed, because they have no app alerts and it is about their own days
    if (kind === "retracted" && opts.byStaff && who?.access === "link" && requestId) await mailLinkRetract(svc, who, o.name, requestId, actorName, origin);
    if (!o.notify_email && !o.notify_push) return;
    if (linkAnswer && kind === "declined") return;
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

type LinkReq = { member_id: string; from_date: string; from_part: "full" | "am" | "pm"; to_date: string; to_part: "full" | "am" | "pm"; mid_part: "full" | "am" | "pm"; days: number; status: string; decided_by: string | null; decision_note: string | null };
/** One request of a link person and the token of their page (decrypted); null when either is missing or the request is not theirs. */
async function linkRequest(svc: NonNullable<ReturnType<typeof serviceClient>>, who: { id: string }, requestId: string): Promise<{ r: LinkReq; token: string } | null> {
  const [{ data: q }, { data: a }] = await Promise.all([
    svc.from("leave_requests").select("member_id, from_date, from_part, to_date, to_part, mid_part, days, status, decided_by, decision_note").eq("id", requestId).maybeSingle(),
    svc.from("leave_link_access").select("token_enc").eq("member_id", who.id).maybeSingle(),
  ]);
  const r = q as LinkReq | null;
  const enc = (a as { token_enc?: string } | null)?.token_enc;
  if (!r || r.member_id !== who.id || !enc) return null;
  const token = decryptToken(enc);
  return token ? { r, token } : null;
}

/** The "approved / declined" email to a person on a private link. Never fails the request. */
async function mailLinkAnswer(svc: NonNullable<ReturnType<typeof serviceClient>>, who: { id: string; email: string; first_name?: string | null }, org: string, requestId: string, members: readonly { id: string; email: string; first_name?: string | null }[], origin: string) {
  try {
    const x = await linkRequest(svc, who, requestId);
    if (!x || !["approved", "declined"].includes(x.r.status)) return;
    const { r, token } = x;
    const by = members.find((m) => m.id === r.decided_by);
    const app = (await getBrand().then((b) => b.appName, () => null)) || "the app";
    const mail = decisionEmail({ approved: r.status === "approved", org, firstName: who.first_name ?? null, dates: rangeText(r.from_date, r.from_part, r.to_date, r.to_part, r.mid_part), days: Number(r.days), by: by ? by.first_name || by.email.split("@")[0] : null, note: r.decision_note, url: `${origin}/l/${token}`, app });
    await sendEmail({ to: who.email, ...mail });
  } catch (e) { console.error("[leave link mail]", e instanceof Error ? e.message : e); }
}

/** The "your approved time off was retracted" email to a person on a private link. `by` is the first name of the owner or HR who did it. Never fails the request. */
async function mailLinkRetract(svc: NonNullable<ReturnType<typeof serviceClient>>, who: { id: string; email: string; first_name?: string | null }, org: string, requestId: string, by: string, origin: string) {
  try {
    const x = await linkRequest(svc, who, requestId);
    if (!x || x.r.status !== "cancelled") return;
    const app = (await getBrand().then((b) => b.appName, () => null)) || "the app";
    const mail = retractEmail({ org, firstName: who.first_name ?? null, dates: rangeText(x.r.from_date, x.r.from_part, x.r.to_date, x.r.to_part, x.r.mid_part), days: Number(x.r.days), by: by && by !== "Someone" ? by : null, url: `${origin}/l/${x.token}`, app });
    await sendEmail({ to: who.email, ...mail });
  } catch (e) { console.error("[leave link retract mail]", e instanceof Error ? e.message : e); }
}
