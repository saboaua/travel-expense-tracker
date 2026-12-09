"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fmtDays, type DayPart } from "@/lib/leave/days";
import { rangeText } from "@/lib/leave/format";
import { KIND_LABEL, ledgerWarnings, withoutCancelled, type HistoryLine } from "@/lib/leave/ledger-check";

type Check = { daysPerYear: number | null; defaultDays: number; extraDays: number; startYear: number };

/**
 * Every line behind one person's days for a year, oldest first: yearly days, carried in, bonus, extra, taken, closed.
 * With `check` (staff looking at someone), a warning appears when something looks like too many days.
 */
export function LedgerHistory({ memberId, year, tick, title, check }: { memberId: string; year: number; tick?: unknown; title: string; check?: Check }) {
  const [rows, setRows] = useState<HistoryLine[] | null>(null);
  const [shut, setShut] = useState<Map<string, string>>(new Map());
  const [booked, setBooked] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let live = true;
    setRows(null);
    createClient().from("leave_ledger").select("id, kind, days, note, period, created_at, ref").eq("member_id", memberId).eq("year", year).order("created_at", { ascending: true }).limit(500)
      .then(async ({ data, error }) => {
        const list = error ? [] : ((data ?? []) as unknown as HistoryLine[]).map((r) => ({ ...r, days: Number(r.days) }));
        const refs = list.filter((r) => r.kind === "closed" && r.ref).map((r) => r.ref as string);
        const days = new Map<string, string>();
        if (refs.length) {
          const { data: c } = await createClient().from("leave_closed_days").select("id, closed_date").in("id", refs);
          for (const x of (c ?? []) as { id: string; closed_date: string }[]) days.set(x.id, x.closed_date);
        }
        const reqRefs = [...new Set(list.filter((r) => (r.kind === "taken" || r.kind === "giveback") && r.ref).map((r) => r.ref as string))];
        const asked = new Map<string, string>();
        if (reqRefs.length) {
          const { data: q } = await createClient().from("leave_requests").select("id, from_date, from_part, to_date, to_part, mid_part").in("id", reqRefs);
          for (const x of (q ?? []) as { id: string; from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; mid_part: DayPart | null }[]) asked.set(x.id, rangeText(x.from_date, x.from_part, x.to_date, x.to_part, x.mid_part ?? "full"));
        }
        if (live) { setShut(days); setBooked(asked); setRows(list); }
      });
    return () => { live = false; };
  }, [memberId, year, tick]);
  if (!rows) return <p className="text-xs text-muted-foreground" role="status">Loading…</p>;
  const warnings = check ? ledgerWarnings(rows, check, year) : [];
  const total = rows.reduce((n, r) => n + r.days, 0);
  const { lines: shown, hidden } = withoutCancelled(rows);
  const dayOf = (r: HistoryLine) => (r.kind === "closed" && r.ref && shut.get(r.ref) ? `Closed ${when(`${shut.get(r.ref)}T12:00:00`)}` : null);
  const forDays = (r: HistoryLine) => ((r.kind === "taken" || r.kind === "giveback") && r.ref ? booked.get(r.ref) ?? null : null);
  const signed = (n: number) => `${n > 0 ? "+" : ""}${fmtDays(n)}`;
  const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
  return (
    <section className="space-y-3" aria-label={title} data-testid="ledger-history">
      <h3 className="text-sm font-extrabold">{title}</h3>
      {warnings.length > 0 && (
        <ul className="space-y-1 rounded-xl bg-amber-50 p-3 text-xs text-amber-950 dark:bg-amber-950 dark:text-amber-50" data-testid="ledger-warnings">
          {warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}
      {rows.length === 0 ? <p className="text-xs text-muted-foreground">No days have been added for {year} yet.</p> : (
        <ul className="divide-y rounded-xl border text-sm">
          {shown.map((r, i) => (
            <li key={r.id ?? i} className="flex items-start justify-between gap-3 px-3 py-2">
              <span className="min-w-0"><b className="block text-[13px]">{KIND_LABEL[r.kind] ?? r.kind}</b><span className="block text-xs text-muted-foreground">{(forDays(r) ? [forDays(r), `${r.kind === "giveback" ? "cancelled" : "asked"} ${when(r.created_at)}`] : [dayOf(r) ?? when(r.created_at), r.note && r.note !== KIND_LABEL[r.kind] ? r.note : null]).filter(Boolean).join(" · ")}</span></span>
              <b className={`shrink-0 tabular-nums ${r.days < 0 ? "text-red-700" : ""}`}>{signed(r.days)}</b>
            </li>
          ))}
          {hidden > 0 && <li className="px-3 py-2 text-xs text-muted-foreground" data-testid="ledger-cancelled">{hidden} cancelled {hidden === 1 ? "request is" : "requests are"} not listed: the days went back.</li>}
          <li className="flex items-center justify-between px-3 py-2 font-extrabold"><span>Days left</span><span className="tabular-nums">{fmtDays(total)}</span></li>
        </ul>
      )}
    </section>
  );
}
