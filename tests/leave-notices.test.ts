import { DEFAULT_PUSH_PREFS, PUSH_PREF_KEYS } from "../src/lib/push-prefs";
import { pushMessage } from "../src/lib/push-text";
import { noticeRecipients, noticeText, onlySickViewers, type NoticeMember } from "../src/lib/leave/notices";

let failed = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const m = (id: string, role: NoticeMember["role"], extra: Partial<NoticeMember> = {}): NoticeMember => ({ id, email: `${id}@x.com`, role, can_approve: false, status: "joined", approver_id: null, user_id: id, ...extra });
const members = [m("owner", "owner"), m("hr", "hr"), m("pia", "approver"), m("tom", "approver"), m("maria", "employee", { approver_id: "pia" }), m("jon", "employee"), m("gone", "approver", { status: "removed" }), m("wait", "hr", { status: "invited" })];
const ids = (r: NoticeMember[]) => r.map((x) => x.id).sort();

const rules = [{ event: "vacation_requested", role: "approver" as const, member_id: null }, { event: "vacation_approved", role: "hr" as const, member_id: null }, { event: "vacation_approved", role: "owner" as const, member_id: null }];
eq(ids(noticeRecipients("vacation_requested", rules, members, "maria")), ["pia"], "an assigned approver is told, not every approver");
eq(ids(noticeRecipients("vacation_requested", rules, members, "jon")), ["pia", "tom"], "with nobody assigned every approver is told");
eq(ids(noticeRecipients("vacation_approved", rules, members, "maria")), ["hr", "owner"], "roles are told on approval; invited and removed people are not");
eq(ids(noticeRecipients("sick_reported", rules, members, "maria")), [], "no rule, no notice");
eq(ids(noticeRecipients("vacation_approved", [...rules, { event: "vacation_approved", role: null, member_id: "jon" }], members, "maria")), ["hr", "jon", "owner"], "a named person is added");
eq(ids(noticeRecipients("vacation_approved", [{ event: "vacation_approved", role: null, member_id: "maria" }], members, "maria")), [], "the person is never told about their own request");
eq(ids(noticeRecipients("vacation_approved", [{ event: "vacation_approved", role: null, member_id: "gone" }], members, "maria")), [], "a removed person is not told");
eq(ids(noticeRecipients("vacation_approved", [{ event: "vacation_approved", role: "hr", member_id: null }, { event: "vacation_approved", role: null, member_id: "hr" }], members, "maria")), ["hr"], "each person once");

eq(ids(onlySickViewers(noticeRecipients("sick_reported", [{ event: "sick_reported", role: null, member_id: "jon" }, { event: "sick_reported", role: "hr", member_id: null }], members, "maria"))), ["hr"], "sick detail never reaches a plain employee, even when named");
for (const k of ["requested", "approved", "declined", "edited", "retracted", "move_requested", "moved", "sick_reported", "sick_confirmed"] as const) {
  const t = noticeText(k, "Maria", "Harbor", "Vifolio");
  eq(/\d/.test(t.text), false, `${k}: no dates or amounts`);
  eq(t.text.includes("Vifolio"), true, `${k}: uses the app name it is given`);
}
for (const item of ["requested", "approved", "declined", "edited", "retracted", "move_requested", "moved", "sick_reported", "sick_confirmed"]) {
  const m = pushMessage("leave", { item }, "details", "2026-12-05");
  eq(/\d/.test(m.body) || /@/.test(m.body), false, `phone alert ${item}: no dates, names or amounts`);
  eq(m.body === pushMessage("leave", { item }, "private", "2026-12-05").body, false, `phone alert ${item}: details wording differs from private`);
}
eq(pushMessage("leave", { item: "other" }, "details").body, pushMessage("leave", undefined, "private").body, "unknown item falls back to the generic text");
eq([(PUSH_PREF_KEYS as readonly string[]).includes("leave"), DEFAULT_PUSH_PREFS.leave], [true, true], "the leave alert switch exists and is on");
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("leave notices ok");
