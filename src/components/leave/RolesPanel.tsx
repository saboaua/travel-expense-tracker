"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { useConfirm } from "@/components/ui/confirm";
import { Plus } from "lucide-react";
import { Chip, Field } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { ASSIGNABLE_ROLES, ROLE_LABEL, isRole, type Role } from "@/lib/leave/permissions";
import type { OrgState, RoleRow } from "@/lib/leave/use-leave";

/** What a role lets a person do, in plain words. */
export const roleExtras = (r: Pick<RoleRow, "can_approve" | "can_export" | "approves_own">) => [r.can_approve && "can approve", r.can_export && "can export", r.approves_own && "approves own"].filter(Boolean).join(", ");

/** A role's row for a person: the one they hold, or the built-in row for their role when it was never tied to one. */
export const roleOf = (roles: readonly RoleRow[], m: { role: Role; role_id?: string | null }) => roles.find((r) => r.id === m.role_id) ?? roles.find((r) => r.builtin && r.base === m.role);

/** The roles someone can be given: every role in the list (built-in ones first). Only the owner can give HR or an HR-based role. */
export function roleChoices(roles: readonly RoleRow[], actor: Role) {
  const okBase = (b: Role) => b !== "hr" || actor === "owner";
  if (!roles.some((r) => r.builtin)) return ASSIGNABLE_ROLES.filter(okBase).map((r) => ({ value: r as string, label: ROLE_LABEL[r], custom: null as RoleRow | null })).concat(roles.filter((r) => okBase(r.base)).map((r) => ({ value: `r:${r.id}`, label: `${r.name} (${ROLE_LABEL[r.base]})`, custom: r })));
  return sortRoles(roles).filter((r) => okBase(r.base)).map((r) => ({ value: `r:${r.id}`, label: r.builtin ? r.name : `${r.name} (${ROLE_LABEL[r.base]})`, custom: r as RoleRow | null }));
}
const sortRoles = (roles: readonly RoleRow[]) => [...roles].sort((a, b) => Number(!!b.builtin) - Number(!!a.builtin) || (a.builtin ? ASSIGNABLE_ROLES.indexOf(a.base) - ASSIGNABLE_ROLES.indexOf(b.base) : a.name.localeCompare(b.name)));

/** Roles made for the positions in this business. The owner and HR add, edit and delete them; a role is a name on a built-in role plus the extras it carries. */
export function RolesPanel({ s, onNote, onError }: { s: OrgState; onNote: (m: string | null) => void; onError: (m: string | null) => void }) {
  const confirm = useConfirm();
  const mine = s.me!;
  const [open, setOpen] = useState<RoleRow | "new" | null>(null);
  const count = (r: RoleRow) => s.members.filter((m) => (m.role_id ? m.role_id === r.id : !!r.builtin && m.role === r.base)).length;

  async function remove(r: RoleRow) {
    const n = count(r);
    if (!(await confirm({ title: `Delete ${r.name}?`, message: n ? `${n} ${n === 1 ? "person has" : "people have"} this role. They keep what they can do now, but lose the name.` : "No one has this role.", confirmLabel: "Delete", destructive: true }))) return;
    onError(null);
    const x = await createClient().rpc("leave_delete_role", { p_role: r.id });
    if (x.error) return onError(leaveMessage(leaveCode(x.error.message)));
    onNote(`Deleted ${r.name}.`); await s.reload();
  }

  return (
    <section className="rounded-2xl border bg-card p-4 md:p-5" data-testid="leave-roles">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="text-lg font-bold leading-tight">Roles</h3><p className="text-xs text-muted-foreground">Rename a built-in role or make your own for each position, such as Supervisor or Payroll.</p></div>
        <Button size="sm" className="h-11 md:h-9" onClick={() => setOpen("new")} data-testid="roles-add"><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Add a role</Button>
      </div>
      <ul className="divide-y" data-testid="roles-list">
        <li className="py-3" data-testid="roles-owner">
          <div className="flex flex-wrap items-center gap-2"><b className="text-sm">Owner</b><Chip tone="good">Built in</Chip></div>
          <p className="text-xs text-muted-foreground">Does everything, including plans and billing. There is one owner and it cannot be changed.</p>
        </li>
        {sortRoles(s.roles).map((r) => (
          <li key={r.id} className="py-3" data-testid="roles-row">
            <div className="flex flex-wrap items-center gap-2">
              <b className="min-w-0 truncate text-sm">{r.name}</b>
              {r.builtin ? <Chip tone="good">Built in</Chip> : <Chip>{ROLE_LABEL[r.base]}</Chip>}
              <span className="text-xs tabular-nums text-muted-foreground">{count(r)} {count(r) === 1 ? "person" : "people"}</span>
              {(r.base !== "hr" || mine.role === "owner") && (
                <span className="ml-auto flex gap-2">
                  <Button variant="outline" size="sm" className="h-11 md:h-9" onClick={() => setOpen(r)} data-testid="roles-edit">Edit</Button>
                  {!r.builtin && <Button variant="outline" size="sm" className="h-11 text-red-700 md:h-9 dark:text-red-300" onClick={() => void remove(r)} data-testid="roles-delete">Delete</Button>}
                </span>
              )}
            </div>
            {roleExtras(r) && <p className="mt-1 text-xs text-muted-foreground">{roleExtras(r)}</p>}
          </li>
        ))}
      </ul>
      {open && <RoleSheet s={s} role={open === "new" ? null : open} onClose={() => setOpen(null)} onSaved={async (m) => { setOpen(null); onNote(m); await s.reload(); }} />}
    </section>
  );
}

function RoleSheet({ s, role, onClose, onSaved }: { s: OrgState; role: RoleRow | null; onClose: () => void; onSaved: (m: string) => Promise<void> }) {
  const mine = s.me!;
  const [name, setName] = useState(role?.name ?? "");
  const [base, setBase] = useState<Role>(role?.base ?? "employee");
  const [canApprove, setCanApprove] = useState(role?.can_approve ?? false);
  const [canExport, setCanExport] = useState(role?.can_export ?? false);
  const [approvesOwn, setApprovesOwn] = useState(role?.approves_own ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bases = ASSIGNABLE_ROLES.filter((b) => b !== "hr" || mine.role === "owner");
  const view = base === "view";

  async function save() {
    if (!name.trim()) return setError("Give the role a name.");
    setBusy(true); setError(null);
    const r = await createClient().rpc("leave_save_role", { p_org: s.org!.id, p_id: role?.id ?? null, p_name: name.trim(), p_base: base, p_can_approve: !view && canApprove, p_can_export: canExport, p_approves_own: !view && approvesOwn });
    setBusy(false);
    if (r.error) return setError(leaveMessage(leaveCode(r.error.message)));
    await onSaved(role ? (role.builtin ? `Saved ${name.trim()}.` : `Saved ${name.trim()}. Everyone with this role follows the change.`) : `Added ${name.trim()}.`);
  }

  return (
    <BottomSheet title={role ? (role.builtin ? "Edit built-in role" : "Edit role") : "Add a role"} onClose={onClose} testId="role-sheet">
      <div className="space-y-3 pb-4">
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-100" role="alert">{error}</p>}
        <Field id="role-name" label="Role name"><Input id="role-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Supervisor" className="h-12" data-testid="role-name" /></Field>
        <Field id="role-base" label="Works like"><Select id="role-base" value={base} disabled={!!role?.builtin} onChange={(e) => isRole(e.target.value) && setBase(e.target.value)} className="h-12" data-testid="role-base">{bases.map((b) => <option key={b} value={b}>{ROLE_LABEL[b]}</option>)}</Select></Field>
        <p className="text-xs text-muted-foreground">{role?.builtin ? "Its permissions stay as they are. You can rename it and set the extras a person starts with when you give them this role." : base === "hr" ? "Manages people, days, holidays and what HR is allowed to open." : base === "approver" ? "Answers requests and confirms sick leave." : base === "view" ? "Sees the team calendar only." : "Asks for time off and reports sick leave."}</p>
        <div className="space-y-1 text-sm">
          {!view && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={canApprove} onChange={(e) => setCanApprove(e.target.checked)} className="h-5 w-5" /> Can approve</label>}
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={canExport} onChange={(e) => setCanExport(e.target.checked)} className="h-5 w-5" /> Can export</label>
          {!view && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={approvesOwn} onChange={(e) => setApprovesOwn(e.target.checked)} className="h-5 w-5" /> Approves own requests</label>}
        </div>
        <Button className="h-11 w-full" disabled={busy} onClick={() => void save()} data-testid="role-save">Save role</Button>
      </div>
    </BottomSheet>
  );
}
