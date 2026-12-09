"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { History } from "lucide-react";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { AUDIT_GROUPS, describeAudit, isLedgerNoise, type AuditRow } from "@/lib/leave/audit";
import { nameOf } from "@/lib/leave/format";
import type { OrgState } from "@/lib/leave/use-leave";

const PAGE = 100;
const BASIC = 25;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Who changed what, newest first. Every plan sees the latest changes to people, requests and settings; the full log (also the daily days, with filters and older pages) is a plan feature. */
export function HistoryTab({ s }: { s: OrgState }) {
  const full = s.features.audit_full;
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [group, setGroup] = useState("all");
  const orgId = s.org!.id;

  const load = useCallback(async (from: number) => {
    setBusy(true);
    const r = await createClient().from("leave_audit").select("id, actor_id, table_name, action, before, after, created_at").eq("org_id", orgId).order("created_at", { ascending: false }).range(from, from + PAGE - 1);
    setBusy(false);
    if (r.error) return setError("The history could not load. Reload and try again.");
    const got = (r.data ?? []) as unknown as AuditRow[];
    setRows((prev) => (from === 0 ? got : [...prev, ...got]));
    setMore(full && got.length === PAGE);
  }, [orgId, full]);
  useEffect(() => { void load(0); }, [load]);

  // the stored values of every request seen in the log, so a move can say which dates it replaced
  const requests = useMemo(() => { const m = new Map<string, Record<string, unknown>>(); for (const r of rows) { const v = r.after ?? r.before; if (r.table_name === "leave_requests" && v && typeof v.id === "string" && !m.has(v.id)) m.set(v.id, v); } return m; }, [rows]);
  const ctx = useMemo(() => ({
    member: (id: unknown) => nameOf(s.members.find((m) => m.id === id)?.email),
    actor: (u: string | null) => (u ? nameOf(s.members.find((m) => m.user_id === u)?.email ?? "someone") : "The system"),
    request: (rid: unknown) => (typeof rid === "string" ? requests.get(rid) ?? null : null),
  }), [s.members, requests]);
  const shown = useMemo(() => {
    const items = rows.filter((r) => full || !isLedgerNoise(r)).map((r) => ({ r, d: describeAudit(r, ctx) })).filter((x) => group === "all" || x.d.group === group);
    return full ? items : items.slice(0, BASIC);
  }, [rows, ctx, group, full]);

  return (
    <div className="space-y-3" data-testid="leave-history">
      <Msg error={error} testId="history" />
      {full ? (
        <div><label htmlFor="hist-group" className="mb-1 block text-xs text-muted-foreground">Show</label><Select id="hist-group" value={group} onChange={(e) => setGroup(e.target.value)} className="h-12" data-testid="hist-group">{AUDIT_GROUPS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</Select></div>
      ) : <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground" data-testid="hist-limited">Showing the latest {BASIC} changes. The full history, with filters and older entries, is part of a business plan.</p>}
      <SetupCard icon={History} title="Changes" help="Who changed what, newest first" end={shown.length > 0 ? <HeaderChip>{shown.length}</HeaderChip> : undefined} bodyClassName="space-y-0 px-4 py-0">
        {busy && rows.length === 0 ? <p className="py-4 text-sm text-muted-foreground">Loading…</p> : shown.length === 0 ? <p className="py-4 text-sm text-muted-foreground" data-testid="hist-empty">Nothing here yet.</p> : (
          <ul className="divide-y">
            {shown.map(({ r, d }) => <li key={r.id} className="py-2.5 text-sm" data-testid="hist-row"><span className="block">{d.text}</span><span className="block text-xs text-muted-foreground">{when(r.created_at)}</span></li>)}
          </ul>
        )}
      </SetupCard>
      {more && <Button variant="outline" className="h-11 w-full" disabled={busy} onClick={() => void load(rows.length)} data-testid="hist-more">Show older</Button>}
    </div>
  );
}
