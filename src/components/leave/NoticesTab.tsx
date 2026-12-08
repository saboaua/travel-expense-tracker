"use client";

import { useState } from "react";
import { Bell, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Msg, Panel } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import type { NoticeRule, OrgState } from "@/lib/leave/use-leave";

export const NOTICE_EVENTS = [
  { id: "vacation_requested", label: "Vacation requested" },
  { id: "vacation_approved", label: "Vacation approved" },
  { id: "sick_reported", label: "Sick reported" },
  { id: "sick_confirmed", label: "Sick confirmed" },
] as const;
const ROLES = [{ id: "approver", label: "Their approver" }, { id: "hr", label: "HR" }, { id: "owner", label: "Owner" }] as const;

/** Who is told about vacation and sick leave. Roles first, then named people on top. Sick details only ever go to the owner, HR and approvers. */
export function NoticesTab({ s }: { s: OrgState }) {
  const org = s.org!;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const db = () => createClient();
  const done = async (err?: string) => { setBusy(false); if (err) setError(leaveMessage(leaveCode(err))); await s.reload(); };
  const roleRule = (event: string, role: string) => s.rules.find((r) => r.event === event && r.role === role);
  const people = (event: string) => s.rules.filter((r) => r.event === event && r.member_id);
  const nameOf = (r: NoticeRule) => s.members.find((m) => m.id === r.member_id)?.email ?? "removed";

  async function toggleRole(event: string, role: "approver" | "hr" | "owner", on: boolean) {
    setBusy(true); setError(null);
    const found = roleRule(event, role);
    const r = on ? await db().from("leave_notify_rules").insert({ org_id: org.id, event, role }) : found ? await db().from("leave_notify_rules").delete().eq("id", found.id) : { error: null };
    await done(r.error?.message);
  }
  async function addPerson(event: string, memberId: string) {
    if (!memberId) return;
    setBusy(true); setError(null);
    const r = await db().from("leave_notify_rules").insert({ org_id: org.id, event, member_id: memberId });
    await done(r.error?.message);
  }
  async function removeRule(id: string) {
    setBusy(true); setError(null);
    const r = await db().from("leave_notify_rules").delete().eq("id", id);
    await done(r.error?.message);
  }
  async function channel(col: "notify_push" | "notify_email", v: boolean) {
    setBusy(true); setError(null);
    const r = await db().from("leave_orgs").update({ [col]: v }).eq("id", org.id);
    await done(r.error?.message);
  }

  return (
    <div className="space-y-3" data-testid="leave-notices">
      <Msg error={error} testId="notices" />
      {NOTICE_EVENTS.map((ev) => (
        <Panel key={ev.id} icon={Bell} title={ev.label} testId={`notice-${ev.id}`}>
          <div className="flex flex-wrap gap-x-5">
            {ROLES.map((r) => (
              <label key={r.id} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" disabled={busy} checked={!!roleRule(ev.id, r.id)} onChange={(e) => void toggleRole(ev.id, r.id, e.target.checked)} data-testid={`notice-${ev.id}-${r.id}`} />{r.label}</label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {people(ev.id).map((r) => (
              <span key={r.id} className="inline-flex items-center gap-1 rounded-full border bg-card py-0.5 pl-3 pr-1 text-sm font-semibold" data-testid="notice-person">{nameOf(r)}<Button type="button" variant="ghost" className="h-8 w-8 rounded-full p-0 text-base leading-none md:h-8" aria-label={`Stop telling ${nameOf(r)}`} disabled={busy} onClick={() => void removeRule(r.id)}>×</Button></span>
            ))}
          </div>
          <div>
            <label htmlFor={`add-${ev.id}`} className="mb-1 block text-xs text-muted-foreground">Also tell</label>
            <Select id={`add-${ev.id}`} value="" disabled={busy} onChange={(e) => void addPerson(ev.id, e.target.value)} className="h-12" data-testid={`notice-add-${ev.id}`}>
              <option value="">Add a person…</option>
              {s.members.filter((m) => !people(ev.id).some((r) => r.member_id === m.id)).map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}
            </Select>
          </div>
        </Panel>
      ))}
      <Panel icon={Send} title="Send by" hint="Notices never include dates or amounts. Details are inside the app, for people allowed to see them. Anyone who isn't the owner, HR or an approver only hears that a team member is away.">
        <div className="flex items-center justify-between"><span className="text-sm">Push</span><Switch checked={org.notify_push} onChange={(v) => void channel("notify_push", v)} label="Send by push" disabled={busy} testId="notice-push" /></div>
        <div className="flex items-center justify-between"><span className="text-sm">Email</span><Switch checked={org.notify_email} onChange={(v) => void channel("notify_email", v)} label="Send by email" disabled={busy} testId="notice-email" /></div>
      </Panel>
    </div>
  );
}
