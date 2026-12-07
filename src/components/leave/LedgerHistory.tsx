"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fmtDays } from "@/lib/leave/days";
import { KIND_LABEL, ledgerWarnings, type HistoryLine } from "@/lib/leave/ledger-check";

type Check = { daysPerYear: number | null; defaultDays: number; extraDays: number; startYear: number };

/**
 * Every line behind one person's days for a year, oldest first: yearly days, carried in, bonus, extra, taken, closed.
 * With `check` (staff looking at someone), a warning appears when something looks like too many days.
 */
export function LedgerHistory({ memberId, year, tick, title, check }: { memberId: string; year: number; tick?: unknown; title: string; check?: Check }) {
  const [rows, setRows] = useState<HistoryLine[] | null>(null);
  useEffect(() => {
    let live = true;
    setRows(null);
    createClient().from("leave_ledger").select("id, kind, days, note, period, created_at").eq("member_id", memberId).eq("year", year).order("created_at", { ascending: true }).limit(500)
      .then(({ data, error }) => { if (live) setRows(error ? [] : ((data ?? []) as unknown as HistoryLine[]).map((r) => ({ ...r, days: Number(r.days) }))); });
    return () => { live = false; };
  }, [memberId, year, tick]);
  if (!rows) return <p className="text-xs text-muted-foreground" role="status">Loading…</p>;
  const warnings = check ? ledgerWarnings(rows, check, year) : [];
  const total = rows.reduce((n, r) => n + r.days, 0);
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
          {rows.map((r, i) => (
            <li key={r.id ?? i} className="flex items-start justify-between gap-3 px-3 py-2">
              <span className="min-w-0"><b className="block text-[13px]">{KIND_LABEL[r.kind] ?? r.kind}</b><span className="block text-xs text-muted-foreground">{[when(r.created_at), r.note && r.note !== KIND_LABEL[r.kind] ? r.note : null].filter(Boolean).join(" · ")}</span></span>
              <b className={`shrink-0 tabular-nums ${r.days < 0 ? "text-red-700" : ""}`}>{signed(r.days)}</b>
            </li>
          ))}
          <li className="flex items-center justify-between px-3 py-2 font-extrabold"><span>Days left</span><span className="tabular-nums">{fmtDays(total)}</span></li>
        </ul>
      )}
    </section>
  );
}
