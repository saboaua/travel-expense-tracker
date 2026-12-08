"use client";

import { useMemo, useState } from "react";
import { KeyRound, Link2, RefreshCw, Send, UserCheck, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { LinkConfirmSheet, SendLinkSheet } from "@/components/leave/SendLinkSheet";
import { addLinkPerson, linkAction } from "@/components/leave/link/api";
import { linkStatus } from "@/lib/leave/link-ui";
import { useConfirm } from "@/components/ui/confirm";
import { Chip, Field, Msg, Panel, RoleBadge } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { proRate } from "@/lib/leave/allowance";
import { fmtDays } from "@/lib/leave/days";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { ROLE_LABEL, ROLES, can, canEditBalanceOf, canManage } from "@/lib/leave/permissions";
import { inviteState } from "@/lib/leave/plan";
import { canSection } from "@/lib/leave/sections";
import { personDetail, personName } from "@/lib/leave/person";
import { EditIdentity, NameInputs } from "@/components/leave/PersonFields";
import { initialsOf } from "@/lib/leave/card";
import { RolesPanel, roleChoices, roleExtras, roleOf } from "@/components/leave/RolesPanel";
import type { MemberRow, OrgState } from "@/lib/leave/use-leave";

const nameOf = personName;
const toNum = (v: string): number | null => { if (v.trim() === "") return null; const n = Number(v.replace(",", ".")); return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 2) / 2 : NaN; };

/** Add people by email, give them a role and extras, set their days and who approves them. Owner and HR only. */
export function PeopleTab({ s }: { s: OrgState }) {
  const confirm = useConfirm();
  const { org, me } = s;
  const [email, setEmail] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [number, setNumber] = useState("");
  const [role, setRole] = useState("");
  const [days, setDays] = useState(String(org?.default_days ?? 20));
  const [approver, setApprover] = useState("");
  const [onSchedule, setOnSchedule] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [mode, setMode] = useState<"account" | "link">("account");
  const [sheet, setSheet] = useState<{ kind: "send"; m: MemberRow; link: string } | { kind: "reset" | "replace"; m: MemberRow } | null>(null);
  const linkOnly = mode === "link";
  const mine = me!;
  const choices = useMemo(() => roleChoices(s.roles, mine.role), [s.roles, mine.role]);
  const approvers = useMemo(() => s.members.filter((m) => m.role === "owner" || m.role === "approver" || m.can_approve || m.role === "hr"), [s.members]);
  const sorted = useMemo(() => [...s.members].sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.email.localeCompare(b.email)), [s.members]);
  const full = s.used >= s.limit;
  const year = Number(s.today.slice(0, 4));
  const fail = (m: string | undefined) => setError(leaveMessage(leaveCode(m)));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const d = toNum(days);
    if (Number.isNaN(d)) return setError("Days a year must be a number from 0 to 100.");
    const pick = choices.find((c) => c.value === role) ?? choices.find((c) => c.value === "employee" || c.custom?.base === "employee") ?? choices[0];
    const custom = pick?.custom ?? null;
    setBusy(true); setError(null); setNote(null);
    if (linkOnly) {
      const r = await addLinkPerson({ orgId: org!.id, email, approverId: approver || null, days: d, start: s.today, firstName: first, lastName: last, companyNumber: number });
      setBusy(false);
      if (!r.ok) setError(r.error);
      else {
        const who = [first.trim(), last.trim()].filter(Boolean).join(" ") || email.trim();
        const id = r.data.memberId ?? r.data.id;
        setNote(`Added ${who}.${r.data.personError ? ` ${r.data.personError}` : ""}`);
        if (r.data.link && id) setSheet({ kind: "send", m: { id, email: email.trim(), first_name: first.trim(), last_name: last.trim() } as MemberRow, link: r.data.link });
        setEmail(""); setFirst(""); setLast(""); setNumber("");
      }
      return void (await s.reload());
    }
    try {
      const r = await fetch("/api/leave/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orgId: org!.id, email, role: custom ? custom.base : pick?.value ?? role, roleId: custom?.id, canApprove: custom?.can_approve, canExport: custom?.can_export, approvesOwn: custom?.approves_own, onSchedule, approverId: approver || null, days: d, start: s.today, firstName: first, lastName: last, companyNumber: number }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; emailed?: boolean; personError?: string };
      if (!r.ok) setError(j.error ?? "Could not add that person.");
      else {
        const who = [first.trim(), last.trim()].filter(Boolean).join(" ") || email.trim();
        setNote(`${j.emailed ? `Added ${who}. An invite was emailed.` : `Added ${who}. Email is not set up, so ask them to sign in with ${email.trim()}.`}${j.personError ? ` ${j.personError}` : ""}`);
        setEmail(""); setFirst(""); setLast(""); setNumber("");
      }
    } catch { setError("Could not reach the server. Try again."); }
    setBusy(false);
    await s.reload();
  }
  async function resend(m: MemberRow) {
    setBusy(true); setError(null); setNote(null);
    const r = await fetch("/api/leave/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resend: true, memberId: m.id }) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string; emailed?: boolean } | undefined;
    setBusy(false);
    if (!r?.ok) setError(j?.error ?? "Could not send it again."); else setNote(j?.emailed ? `Invite sent again to ${m.email}.` : `Invite renewed for 14 days. Email is not set up, so tell ${m.email} to sign in.`);
    await s.reload();
  }
  /** Send link: asks for the same link again, then opens the sheet. */
  async function openSend(m: MemberRow) {
    setBusy(true); setError(null); setNote(null);
    const r = await linkAction("send", org!.id, m.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (!r.data.link) return setError("The link could not be found. Use Replace link to make a new one.");
    setSheet({ kind: "send", m, link: r.data.link });
  }
  async function runLinkAction(kind: "reset" | "replace", m: MemberRow) {
    setBusy(true); setError(null); setNote(null);
    const r = await linkAction(kind, org!.id, m.id);
    setBusy(false); setSheet(null);
    if (!r.ok) return setError(r.error);
    if (kind === "replace" && r.data.link) setSheet({ kind: "send", m, link: r.data.link });
    else setNote(kind === "reset" ? `${nameOf(m)}'s code was reset. They set up a new one the next time they open the link.` : `${nameOf(m)} has a new link.`);
    await s.reload();
  }
  async function remove(m: MemberRow) {
    if (!(await confirm({ title: "Remove this person?", message: `${nameOf(m)} loses access. Their history stays.`, confirmLabel: "Remove", destructive: true }))) return;
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().rpc("leave_remove_member", { p_member: m.id });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setEditing(null); setNote(`${nameOf(m)} was removed.`);
    await s.reload();
  }

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_22rem]" data-testid="leave-people">
      <div className="space-y-3 lg:col-start-1 lg:row-start-1">
      <Msg error={error} note={note} />
      <SetupCard icon={Users} title="People" help="Active members and pending invitations" end={<span data-testid="leave-places"><HeaderChip>{s.used} of {s.limit} places used</HeaderChip></span>} bodyClassName="space-y-0 px-4 py-4" data-testid="lp-people">
      {full && <p className="mb-3 rounded-xl bg-muted p-3 text-xs text-muted-foreground">Your plan has no free places left. A business plan adds more.</p>}
      <ul className="divide-y" data-testid="lp-list">
        {sorted.map((m) => {
          const st = inviteState(m, new Date());
          const same = m.user_id != null && m.user_id === mine.user_id;
          const manage = canManage(mine, m) && can(mine, "manage_people");
          const label = nameOf(m);
          const isLink = m.access === "link";
          return (
            <li key={m.id} className="py-3" data-testid="lp-row">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary" aria-hidden="true">{initialsOf(label)}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                    <span className="min-w-0"><span className="block truncate text-sm font-semibold">{label}{same && <span className="font-normal text-muted-foreground"> (you)</span>}</span>{(isLink || personDetail(m)) && <span className="block truncate text-xs text-muted-foreground">{isLink ? `Link only · ${m.email}` : personDetail(m)}</span>}</span>
                    <span className="flex flex-wrap items-center gap-1">{isLink ? <Chip tone={linkStatus(m.link_state).tone}>{linkStatus(m.link_state).label}</Chip> : <><RoleBadge role={m.role} label={roleOf(s.roles, m)?.name} />{st.state === "joined" ? <Chip tone="good">Joined</Chip> : st.state === "invited" ? <Chip tone="warn">Invited, {st.daysLeft} day{st.daysLeft === 1 ? "" : "s"} left</Chip> : <Chip tone="warn">Invite expired</Chip>}</>}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {!m.on_schedule || m.role === "view" ? "Not on the schedule" : `${fmtDays(s.allowance.get(m.id) ?? 0)} days${(s.carried.get(m.id) ?? 0) ? ` · ${fmtDays(s.carried.get(m.id) ?? 0)} carried` : ""}`}
                    {m.approver_id ? ` · approver: ${nameOf(s.members.find((x) => x.id === m.approver_id) ?? { email: "removed" })}` : ""}
                    {m.can_approve ? " · can approve" : ""}{m.can_export ? " · can export" : ""}{m.approves_own ? " · approves own" : ""}
                  </p>
                  {manage && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" className="h-11 md:h-9" onClick={() => setEditing(editing === m.id ? null : m.id)} aria-expanded={editing === m.id} data-testid="lp-edit">{editing === m.id ? "Close" : "Edit"}</Button>
                      {!isLink && st.state !== "joined" && <Button variant="outline" size="sm" className="h-11 md:h-9" disabled={busy} onClick={() => void resend(m)} data-testid="lp-resend">Resend invite</Button>}
                      {isLink && (
                        <>
                          <Button variant="outline" size="sm" className="h-11 md:h-9" disabled={busy} onClick={() => void openSend(m)} data-testid="lp-send-link"><Send className="h-3.5 w-3.5" aria-hidden="true" />Send link</Button>
                          <Button variant="outline" size="sm" className={`h-11 md:h-9 ${m.link_state === "locked" ? "text-green-700 dark:text-green-300" : ""}`} disabled={busy} onClick={() => setSheet({ kind: "reset", m })} data-testid="lp-reset-code"><KeyRound className="h-3.5 w-3.5" aria-hidden="true" />Reset code</Button>
                          <Button variant="outline" size="sm" className="h-11 md:h-9" disabled={busy} onClick={() => setSheet({ kind: "replace", m })} data-testid="lp-replace-link"><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Replace link</Button>
                        </>
                      )}
                      {m.role !== "owner" && <Button variant="outline" size="sm" className="h-11 text-red-700 md:h-9 dark:text-red-300" disabled={busy} onClick={() => void remove(m)} data-testid="lp-remove">Remove</Button>}
                    </div>
                  )}
                </div>
              </div>
              {manage && editing === m.id && <EditPerson key={m.id} s={s} m={m} same={same} year={year} onDone={async (msg) => { setEditing(null); setNote(msg); await s.reload(); }} onError={setError} />}
            </li>
          );
        })}
      </ul>
      </SetupCard>
      </div>
      <form onSubmit={add} className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <Panel icon={UserPlus} title="Add a person" hint={linkOnly ? "They get a private link and set up a code app once. Only they can use it." : "They join when they sign in with this email address, within 14 days."} testId="leave-add">
          <div className="space-y-1">
            <span className="block text-xs text-muted-foreground">How will they sign in?</span>
            <Tabs label="How will they sign in" size="lg" fullWidth semantics="group" value={mode} onChange={(v) => setMode(v as typeof mode)} testIdPrefix="lp-mode" options={[{ id: "account", label: "Has an account", icon: UserCheck }, { id: "link", label: "Link only", icon: Link2 }]} />
            <p className="text-xs text-muted-foreground">{linkOnly ? "No account needed. They open a private link on their phone and request time off there." : "They sign in to the app with their own account. We email them an invite."}</p>
          </div>
          <NameInputs id="lp-name" first={first} last={last} number={number} onFirst={setFirst} onLast={setLast} onNumber={setNumber} />
          <Field id="lp-email" label={linkOnly ? "Email (required)" : "Sign-in email"}><Input id="lp-email" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" className="h-12" data-testid="lp-email" /></Field>
          {linkOnly && <p className="-mt-2 text-xs text-muted-foreground">Approved and declined answers are emailed here.</p>}
          <div className={linkOnly ? "" : "grid grid-cols-2 gap-2"}>
            {!linkOnly && <Field id="lp-role" label="Role"><Select id="lp-role" value={role || (choices.find((c) => c.custom?.base === "employee" && c.custom.builtin)?.value ?? "employee")} onChange={(e) => setRole(e.target.value)} className="h-12" data-testid="lp-role">{choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>}
            <Field id="lp-days" label="Days a year"><Input id="lp-days" inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} className="h-12" data-testid="lp-days" /></Field>
          </div>
          <Field id="lp-approver" label="Who approves their requests"><Select id="lp-approver" value={approver} onChange={(e) => setApprover(e.target.value)} className="h-12" data-testid="lp-approver"><option value="">Nobody yet</option>{approvers.map((a) => <option key={a.id} value={a.id}>{nameOf(a)}</option>)}</Select></Field>
          {!linkOnly && <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={onSchedule} onChange={(e) => setOnSchedule(e.target.checked)} className="h-5 w-5" /> On the vacation schedule</label>}
          <Button type="submit" className="h-11 w-full" disabled={busy || !email.trim()} data-testid="lp-add">{linkOnly ? "Add and create link" : "Add and send invite"}</Button>
        </Panel>
      </form>

      {sheet?.kind === "send" && <SendLinkSheet orgId={org!.id} memberId={sheet.m.id} name={nameOf(sheet.m)} firstName={sheet.m.first_name?.trim() || ""} email={sheet.m.email} org={org!.name} link={sheet.link} onClose={() => setSheet(null)} />}
      {sheet?.kind === "reset" && <LinkConfirmSheet title={`Reset ${sheet.m.first_name?.trim() || nameOf(sheet.m)}'s code?`} subtitle={`${nameOf(sheet.m)} · link only`} intro={<>Lost phone? <b>They will set up a new code the next time they open the link.</b></>} bullets={["Their old code and backup codes stop working now", "The lock is cleared and the link stays the same", "Their requests and days are not touched"]} confirmLabel="Reset code" busy={busy} onConfirm={() => void runLinkAction("reset", sheet.m)} onClose={() => setSheet(null)} />}
      {sheet?.kind === "replace" && <LinkConfirmSheet title={`Replace ${sheet.m.first_name?.trim() || nameOf(sheet.m)}'s link?`} subtitle={`${nameOf(sheet.m)} · link only`} intro={<>Use this when the link may have reached the wrong person. <b>You get a new link to send.</b></>} bullets={["The old link stops working at once", "Everyone signed in with it is signed out", "Their code app and backup codes keep working on the new link"]} confirmLabel="Replace link" destructive busy={busy} onConfirm={() => void runLinkAction("replace", sheet.m)} onClose={() => setSheet(null)} />}
      <div className="lg:col-start-1 lg:row-start-2"><RolesPanel s={s} onNote={setNote} onError={setError} /></div>
    </div>
  );
}

function EditPerson({ s, m, same, year, onDone, onError }: { s: OrgState; m: MemberRow; same: boolean; year: number; onDone: (msg: string) => Promise<void>; onError: (m: string | null) => void }) {
  const mine = s.me!;
  const [role, setRole] = useState<string>(roleOf(s.roles, m) ? `r:${roleOf(s.roles, m)!.id}` : m.role);
  const [canApprove, setCanApprove] = useState(m.can_approve);
  const [canExport, setCanExport] = useState(m.can_export);
  const [approvesOwn, setApprovesOwn] = useState(m.approves_own);
  const [modeBusy, setModeBusy] = useState(false);
  const [modeError, setModeError] = useState<string | null>(null);
  /** Mixed lets each person's own "Approves own requests" tick decide; the owner or HR with Settings can switch it here instead of opening Settings. */
  async function switchToMixed() {
    if (!s.org) return;
    setModeBusy(true); setModeError(null);
    const r = await createClient().from("leave_orgs").update({ approval_mode: "mixed" }).eq("id", s.org.id);
    setModeBusy(false);
    if (r.error) return setModeError(leaveMessage(leaveCode(r.error.message)));
    await s.reload();
  }
  const [onSchedule, setOnSchedule] = useState(m.on_schedule);
  const [approver, setApprover] = useState(m.approver_id ?? "");
  const [days, setDays] = useState(m.days_per_year == null ? "" : String(m.days_per_year));
  const [carried, setCarried] = useState(String(s.carried.get(m.id) ?? 0));
  const [busy, setBusy] = useState(false);
  const balanceOk = canEditBalanceOf(mine, same) && canSection(mine.role, s.org?.hr_sections, "staff");
  const choices = roleChoices(s.roles, mine.role);
  const custom = choices.find((c) => c.value === role)?.custom ?? null;
  const fixed = custom && !custom.builtin ? custom : null; // a role you made sets the extras; a built-in one leaves them per person
  const isLink = m.access === "link";
  const approvers = s.members.filter((a) => a.id !== m.id && (a.role === "owner" || a.role === "approver" || a.can_approve || a.role === "hr"));

  async function save() {
    const d = toNum(days), c = toNum(carried);
    if ((d != null && Number.isNaN(d)) || c == null || Number.isNaN(c)) return onError("Days must be numbers from 0 to 100.");
    setBusy(true); onError(null);
    const r = await createClient().rpc("leave_update_member", {
      p_member: m.id, p_role: m.role === "owner" || isLink ? null : custom ? custom.base : role, p_can_approve: isLink ? false : fixed ? fixed.can_approve : canApprove, p_can_export: isLink ? false : fixed ? fixed.can_export : canExport, p_approves_own: isLink ? false : fixed ? fixed.approves_own : approvesOwn, p_on_schedule: onSchedule,
      p_approver: approver || null, p_clear_approver: approver === "",
      p_year: balanceOk && (d != null || c !== (s.carried.get(m.id) ?? 0)) ? year : null,
      p_allowance: balanceOk && d != null ? proRate(d, m.start_date, year) : null,
      p_carried: balanceOk ? c : null, p_days_per_year: balanceOk ? d : null,
    });
    if (r.error) { setBusy(false); return onError(leaveMessage(leaveCode(r.error.message))); }
    // the name of the role follows the person (or goes, when they are back on a built-in role)
    if (m.role !== "owner" && !isLink && (custom?.id ?? null) !== (roleOf(s.roles, m)?.id === m.role_id ? m.role_id ?? null : null)) {
      const x = await createClient().rpc("leave_set_member_role", { p_member: m.id, p_role: custom?.id ?? null });
      if (x.error) { setBusy(false); return onError(leaveMessage(leaveCode(x.error.message))); }
    }
    setBusy(false);
    await onDone(`Saved ${m.email}.`);
  }

  return (
    <div className="mt-3 space-y-3 border-t pt-3" data-testid="lp-editor">
      <EditIdentity m={m} may={canSection(mine.role, s.org?.hr_sections, "people") || canSection(mine.role, s.org?.hr_sections, "staff")} onSaved={onDone} onError={onError} />
      <div className="border-t" />
      {m.role !== "owner" && !isLink && <Field id={`e-role-${m.id}`} label="Role"><Select id={`e-role-${m.id}`} value={role} onChange={(e) => { setRole(e.target.value); const d = choices.find((c) => c.value === e.target.value)?.custom; if (d?.builtin) { setCanApprove(d.can_approve); setCanExport(d.can_export); setApprovesOwn(d.approves_own); } }} className="h-12">{(choices.some((c) => c.value === role) ? choices : [{ value: role, label: ROLE_LABEL[m.role], custom: null }, ...choices]).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>}
      <div className="space-y-1 text-sm">
        {isLink && <p className="text-xs text-muted-foreground">Link people never approve requests. Use the buttons on their row for the link and the code.</p>}
        {!isLink && <>
        {fixed && <p className="text-xs text-muted-foreground">These come from the role{roleExtras(fixed) ? ` (${roleExtras(fixed)})` : ""}. Change them in Roles.</p>}
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={fixed ? fixed.can_approve : canApprove} disabled={!!fixed} onChange={(e) => setCanApprove(e.target.checked)} className="h-5 w-5" /> Can approve</label>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={fixed ? fixed.can_export : canExport} disabled={!!fixed} onChange={(e) => setCanExport(e.target.checked)} className="h-5 w-5" /> Can export</label>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={fixed ? fixed.approves_own : approvesOwn} disabled={!!fixed} onChange={(e) => setApprovesOwn(e.target.checked)} className="h-5 w-5" /> Approves own requests</label>
        {approvesOwn && s.org && s.org.approval_mode !== "mixed" && s.org.approval_mode !== "self" && (
          <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-950 dark:bg-amber-950 dark:text-amber-50" data-testid="approves-own-hint">
            This only works when requests are set to <b>Mixed</b>. They are set to &ldquo;Approvers answer every request&rdquo; now, so {same ? "your" : "this person’s"} requests still wait for another approver. Change it in Settings, under how requests are approved (a plan feature).
            {s.features.self_approve && s.me && canSection(s.me.role, s.org.hr_sections, "settings") && (
              <Button type="button" size="sm" className="mt-2 w-full" disabled={modeBusy} onClick={() => void switchToMixed()} data-testid="approves-own-switch">{modeBusy ? "Switching…" : "Switch to Mixed"}</Button>
            )}
            {modeError && <span className="mt-2 block font-semibold text-red-700 dark:text-red-300" role="alert">{modeError}</span>}
          </p>
        )}
        </>}
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={onSchedule} onChange={(e) => setOnSchedule(e.target.checked)} className="h-5 w-5" /> On the vacation schedule</label>
      </div>
      <Field id={`e-appr-${m.id}`} label="Who approves their requests"><Select id={`e-appr-${m.id}`} value={approver} onChange={(e) => setApprover(e.target.value)} className="h-12"><option value="">Nobody yet</option>{approvers.map((a) => <option key={a.id} value={a.id}>{nameOf(a)}</option>)}</Select></Field>
      {balanceOk ? (
        <div className="grid grid-cols-2 gap-2">
          <Field id={`e-days-${m.id}`} label="Days a year"><Input id={`e-days-${m.id}`} inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} className="h-12" /></Field>
          <Field id={`e-carry-${m.id}`} label={`Carried in to ${year}`}><Input id={`e-carry-${m.id}`} inputMode="decimal" value={carried} onChange={(e) => setCarried(e.target.value)} className="h-12" /></Field>
        </div>
      ) : <p className="text-xs text-muted-foreground">Days are changed in Staff{mine.role === "owner" ? "" : ", by the owner or by HR for others"}.</p>}
      <Button className="h-11 w-full" disabled={busy} onClick={() => void save()} data-testid="lp-save">Save</Button>
    </div>
  );
}
