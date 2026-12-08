"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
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
      <section className="rounded-2xl border bg-card p-4 md:p-5" data-testid="lp-people">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="text-lg font-bold leading-tight">People</h3><p className="text-xs text-muted-foreground">Active members and pending workspace invitations.</p></div>
        <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium tabular-nums" data-testid="leave-places">{s.used} of {s.limit} places used</span>
      </div>
      {full && <p className="mb-3 text-xs text-muted-foreground">Your plan has no free places left. A business plan adds more.</p>}
      <ul className="divide-y" data-testid="lp-list">
        {sorted.map((m) => {
          const st = inviteState(m, new Date());
          const same = m.user_id != null && m.user_id === mine.user_id;
          const manage = canManage(mine, m) && can(mine, "manage_people");
          const label = nameOf(m);
          return (
            <li key={m.id} className="py-3" data-testid="lp-row">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary" aria-hidden="true">{initialsOf(label)}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                    <span className="min-w-0"><span className="block truncate text-sm font-semibold">{label}{same && <span className="font-normal text-muted-foreground"> (you)</span>}</span>{personDetail(m) && <span className="block truncate text-xs text-muted-foreground">{personDetail(m)}</span>}</span>
                    <span className="flex flex-wrap items-center gap-1"><RoleBadge role={m.role} label={roleOf(s.roles, m)?.name} />{st.state === "joined" ? <Chip tone="good">Joined</Chip> : st.state === "invited" ? <Chip tone="warn">Invited, {st.daysLeft} day{st.daysLeft === 1 ? "" : "s"} left</Chip> : <Chip tone="warn">Invite expired</Chip>}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {!m.on_schedule || m.role === "view" ? "Not on the schedule" : `${fmtDays(s.allowance.get(m.id) ?? 0)} days${(s.carried.get(m.id) ?? 0) ? ` · ${fmtDays(s.carried.get(m.id) ?? 0)} carried` : ""}`}
                    {m.approver_id ? ` · approver: ${nameOf(s.members.find((x) => x.id === m.approver_id) ?? { email: "removed" })}` : ""}
                    {m.can_approve ? " · can approve" : ""}{m.can_export ? " · can export" : ""}{m.approves_own ? " · approves own" : ""}
                  </p>
                  {manage && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" className="h-11 md:h-9" onClick={() => setEditing(editing === m.id ? null : m.id)} aria-expanded={editing === m.id} data-testid="lp-edit">{editing === m.id ? "Close" : "Edit"}</Button>
                      {st.state !== "joined" && <Button variant="outline" size="sm" className="h-11 md:h-9" disabled={busy} onClick={() => void resend(m)} data-testid="lp-resend">Resend invite</Button>}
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
      </section>
      </div>
      <form onSubmit={add} className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <Panel title="Add a person" hint="They join when they sign in with this email address, within 14 days." testId="leave-add">
          <NameInputs id="lp-name" first={first} last={last} number={number} onFirst={setFirst} onLast={setLast} onNumber={setNumber} />
          <Field id="lp-email" label="Email"><Input id="lp-email" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" className="h-12" data-testid="lp-email" /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field id="lp-role" label="Role"><Select id="lp-role" value={role || (choices.find((c) => c.custom?.base === "employee" && c.custom.builtin)?.value ?? "employee")} onChange={(e) => setRole(e.target.value)} className="h-12" data-testid="lp-role">{choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
            <Field id="lp-days" label="Days a year"><Input id="lp-days" inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} className="h-12" data-testid="lp-days" /></Field>
          </div>
          <Field id="lp-approver" label="Who approves their requests"><Select id="lp-approver" value={approver} onChange={(e) => setApprover(e.target.value)} className="h-12" data-testid="lp-approver"><option value="">Nobody yet</option>{approvers.map((a) => <option key={a.id} value={a.id}>{nameOf(a)}</option>)}</Select></Field>
          <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={onSchedule} onChange={(e) => setOnSchedule(e.target.checked)} className="h-5 w-5" /> On the vacation schedule</label>
          <Button type="submit" className="h-11 w-full" disabled={busy || !email.trim()} data-testid="lp-add">Add and send invite</Button>
        </Panel>
      </form>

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
  const [onSchedule, setOnSchedule] = useState(m.on_schedule);
  const [approver, setApprover] = useState(m.approver_id ?? "");
  const [days, setDays] = useState(m.days_per_year == null ? "" : String(m.days_per_year));
  const [carried, setCarried] = useState(String(s.carried.get(m.id) ?? 0));
  const [busy, setBusy] = useState(false);
  const balanceOk = canEditBalanceOf(mine, same) && canSection(mine.role, s.org?.hr_sections, "staff");
  const choices = roleChoices(s.roles, mine.role);
  const custom = choices.find((c) => c.value === role)?.custom ?? null;
  const fixed = custom && !custom.builtin ? custom : null; // a role you made sets the extras; a built-in one leaves them per person
  const approvers = s.members.filter((a) => a.id !== m.id && (a.role === "owner" || a.role === "approver" || a.can_approve || a.role === "hr"));

  async function save() {
    const d = toNum(days), c = toNum(carried);
    if ((d != null && Number.isNaN(d)) || c == null || Number.isNaN(c)) return onError("Days must be numbers from 0 to 100.");
    setBusy(true); onError(null);
    const r = await createClient().rpc("leave_update_member", {
      p_member: m.id, p_role: m.role === "owner" ? null : custom ? custom.base : role, p_can_approve: fixed ? fixed.can_approve : canApprove, p_can_export: fixed ? fixed.can_export : canExport, p_approves_own: fixed ? fixed.approves_own : approvesOwn, p_on_schedule: onSchedule,
      p_approver: approver || null, p_clear_approver: approver === "",
      p_year: balanceOk && (d != null || c !== (s.carried.get(m.id) ?? 0)) ? year : null,
      p_allowance: balanceOk && d != null ? proRate(d, m.start_date, year) : null,
      p_carried: balanceOk ? c : null, p_days_per_year: balanceOk ? d : null,
    });
    if (r.error) { setBusy(false); return onError(leaveMessage(leaveCode(r.error.message))); }
    // the name of the role follows the person (or goes, when they are back on a built-in role)
    if (m.role !== "owner" && (custom?.id ?? null) !== (roleOf(s.roles, m)?.id === m.role_id ? m.role_id ?? null : null)) {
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
      {m.role !== "owner" && <Field id={`e-role-${m.id}`} label="Role"><Select id={`e-role-${m.id}`} value={role} onChange={(e) => { setRole(e.target.value); const d = choices.find((c) => c.value === e.target.value)?.custom; if (d?.builtin) { setCanApprove(d.can_approve); setCanExport(d.can_export); setApprovesOwn(d.approves_own); } }} className="h-12">{(choices.some((c) => c.value === role) ? choices : [{ value: role, label: ROLE_LABEL[m.role], custom: null }, ...choices]).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>}
      <div className="space-y-1 text-sm">
        {fixed && <p className="text-xs text-muted-foreground">These come from the role{roleExtras(fixed) ? ` (${roleExtras(fixed)})` : ""}. Change them in Roles.</p>}
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={fixed ? fixed.can_approve : canApprove} disabled={!!fixed} onChange={(e) => setCanApprove(e.target.checked)} className="h-5 w-5" /> Can approve</label>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={fixed ? fixed.can_export : canExport} disabled={!!fixed} onChange={(e) => setCanExport(e.target.checked)} className="h-5 w-5" /> Can export</label>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={fixed ? fixed.approves_own : approvesOwn} disabled={!!fixed} onChange={(e) => setApprovesOwn(e.target.checked)} className="h-5 w-5" /> Approves own requests</label>
        {approvesOwn && s.org && s.org.approval_mode !== "mixed" && s.org.approval_mode !== "self" && (
          <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-950 dark:bg-amber-950 dark:text-amber-50" data-testid="approves-own-hint">
            This only works when requests are set to <b>Mixed</b>. They are set to &ldquo;Approvers answer every request&rdquo; now, so {same ? "your" : "this person’s"} requests still wait for another approver. Change it in Settings, under how requests are approved (a plan feature).
          </p>
        )}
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
