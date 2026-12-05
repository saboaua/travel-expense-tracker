"use client";

import { Chip, Panel, RoleBadge } from "@/components/leave/parts";
import { fmtDays } from "@/lib/leave/days";
import { ROLE_LABEL } from "@/lib/leave/permissions";
import type { OrgState } from "@/lib/leave/use-leave";

/** Your place in the business: role, your days this year, who approves you. */
export function OverviewTab({ s }: { s: OrgState }) {
  const me = s.me!;
  const given = s.allowance.get(me.id) ?? 0, carried = s.carried.get(me.id) ?? 0;
  const onSchedule = me.on_schedule && me.role !== "view";
  const approver = s.members.find((m) => m.id === me.approver_id)?.email ?? null;
  return (
    <div className="space-y-3" data-testid="leave-overview">
      <Panel title="You">
        <div className="flex flex-wrap items-center gap-2 text-sm"><RoleBadge role={me.role} />{me.can_approve && <Chip>Can approve</Chip>}{me.can_export && <Chip>Can export</Chip>}{me.approves_own && <Chip>Approves own requests</Chip>}</div>
        {onSchedule ? (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Days this year</dt><dd className="text-2xl font-bold" data-testid="ov-given">{fmtDays(given)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Carried in</dt><dd className="text-2xl font-bold" data-testid="ov-carried">{fmtDays(carried)}</dd></div>
          </dl>
        ) : <p className="text-sm text-muted-foreground">You are not on the vacation schedule, so you have no days to track.</p>}
        {approver && <p className="text-sm text-muted-foreground">Your requests go to <b className="text-foreground">{approver}</b>.</p>}
      </Panel>
      <Panel title={s.org!.name}>
        <p className="text-sm text-muted-foreground">{s.org!.approval_mode === "approvers" ? "Approvers answer every request." : s.org!.approval_mode === "self" ? "Everyone approves their own requests." : "Some people approve their own requests."} {ROLE_LABEL[me.role]} access.</p>
      </Panel>
    </div>
  );
}
