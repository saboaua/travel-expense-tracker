"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { useConfirm } from "@/components/ui/confirm";
import { Chip, Field, Panel } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { ASSIGNABLE_ROLES, ROLE_LABEL, isRole, type Role } from "@/lib/leave/permissions";
import type { OrgState, RoleRow } from "@/lib/leave/use-leave";

/** What a role lets a person do, in plain words. */
export const roleExtras = (r: Pick<RoleRow, "can_approve" | "can_export" | "approves_own">) => [r.can_approve && "can approve", r.can_export && "can export", r.approves_own && "approves own"].filter(Boolean).join(", ");

/** The roles someone can be given: the built-in ones, then the custom ones. Only the owner can give HR or an HR-based role. */
export function roleChoices(roles: readonly RoleRow[], actor: Role) {
  const okBase = (b: Role) => b !== "hr" || actor === "owner";
  return [
    ...ASSIGNABLE_ROLES.filter(okBase).map((r) => ({ value: r as string, label: ROLE_LABEL[r], custom: null as RoleRow | null })),
    ...roles.filter((r) => okBase(r.base)).map((r) => ({ value: `r:${r.id}`, label: `${r.name} (${ROLE_LABEL[r.base]})`, custom: r as RoleRow | null })),
  ];
}

/** Roles made for the positions in this business. The owner and HR add, edit and delete them; a role is a name on a built-in role plus the extras it carries. */
export function RolesPanel({ s, onNote, onError }: { s: OrgState; onNote: (m: string | null) => void; onError: (m: string | null) => void }) {
  const confirm = useConfirm();
  const mine = s.me!;
  const [open, setOpen] = useState<RoleRow | "new" | null>(null);
  const count = (id: string) => s.members.filter((m) => m.role_id === id).length;

  async function remove(r: RoleRow) {
    const n = count(r.id);
    if (!(await confirm({ title: `Delete ${r.name}?`, message: n ? `${n} ${n === 1 ? "person has" : "people have"} this role. They keep what they can do now, but lose the name.` : "No one has this role.", confirmLabel: "Delete", destructive: true }))) return;
    onError(null);
    const x = await createClient().rpc("leave_delete_role", { p_role: r.id });
    if (x.error) return onError(leaveMessage(leaveCode(x.error.message)));
    onNote(`Deleted ${r.name}.`); await s.reload();
  }

  return (
    <Panel title="Roles" hint="Make a role for each position, such as Supervisor or Payroll. Then pick it when you add or edit a person." testId="leave-roles">
      {s.roles.length === 0 ? <p className="text-sm text-muted-foreground">No roles yet. People use Owner, HR, Approver, Employee or View only.</p> : (
        <ul className="divide-y rounded-xl border" data-testid="roles-list">
          {s.roles.map((r) => (
            <li key={r.id} className="space-y-2 p-3" data-testid="roles-row">
              <div className="flex flex-wrap items-center gap-2">
                <b className="min-w-0 flex-1 truncate text-sm">{r.name}</b>
                <Chip>{ROLE_LABEL[r.base]}</Chip>
                <span className="text-xs text-muted-foreground">{count(r.id)} {count(r.id) === 1 ? "person" : "people"}</span>
              </div>
              {roleExtras(r) && <p className="text-xs text-muted-foreground">{roleExtras(r)}</p>}
              {(r.base !== "hr" || mine.role === "owner") && (
                <div className="flex gap-2">
                  <Button variant="outline" className="h-11" onClick={() => setOpen(r)} data-testid="roles-edit">Edit</Button>
                  <Button variant="outline" className="h-11 text-red-700 dark:text-red-300" onClick={() => void remove(r)} data-testid="roles-delete">Delete</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Button className="h-11 w-full" onClick={() => setOpen("new")} data-testid="roles-add">Add a role</Button>
      {open && <RoleSheet s={s} role={open === "new" ? null : open} onClose={() => setOpen(null)} onSaved={async (m) => { setOpen(null); onNote(m); await s.reload(); }} />}
    </Panel>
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
    await onSaved(role ? `Saved ${name.trim()}. Everyone with this role follows the change.` : `Added ${name.trim()}.`);
  }

  return (
    <BottomSheet title={role ? "Edit role" : "Add a role"} onClose={onClose} testId="role-sheet">
      <div className="space-y-3 pb-4">
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-100" role="alert">{error}</p>}
        <Field id="role-name" label="Role name"><Input id="role-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Supervisor" className="h-12" data-testid="role-name" /></Field>
        <Field id="role-base" label="Works like"><Select id="role-base" value={base} onChange={(e) => isRole(e.target.value) && setBase(e.target.value)} className="h-12" data-testid="role-base">{bases.map((b) => <option key={b} value={b}>{ROLE_LABEL[b]}</option>)}</Select></Field>
        <p className="text-xs text-muted-foreground">{base === "hr" ? "Manages people, days, holidays and what HR is allowed to open." : base === "approver" ? "Answers requests and confirms sick leave." : base === "view" ? "Sees the team calendar only." : "Asks for time off and reports sick leave."}</p>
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
