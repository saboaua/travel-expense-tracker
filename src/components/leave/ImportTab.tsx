"use client";

import { useRef, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Msg, Panel } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { fmtDays } from "@/lib/leave/days";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import type { HistoryRow, SheetProblem } from "@/lib/leave/history-sheet";
import type { OrgState } from "@/lib/leave/use-leave";

const opt = (n: number | null) => (n == null ? "–" : fmtDays(n));
const WHY: Record<string, string> = { not_found: "Nobody with that email is in this business.", bad_year: "The year must be from 2000 to this year.", bad_days: "Use whole or half days.", bad_row: "That row could not be saved." };

/** Leave taken before the business used the app, from an Excel sheet: download the sheet, fill it in, upload it, check it, import it. */
export function ImportTab({ s }: { s: OrgState }) {
  const org = s.org!;
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [problems, setProblems] = useState<SheetProblem[]>([]);
  const [refused, setRefused] = useState<{ row: number; email: string; error: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true); setError(null); setNote(null); setRows(null); setProblems([]); setRefused([]);
    try {
      const body = new FormData(); body.append("orgId", org.id); body.append("file", file);
      const r = await fetch("/api/leave/history", { method: "POST", body });
      const j = (await r.json().catch(() => ({}))) as { error?: string; rows?: HistoryRow[]; problems?: SheetProblem[] };
      if (!r.ok) setError(j.error ?? "Could not read that file.");
      else { setRows(j.rows ?? []); setProblems(j.problems ?? []); }
    } catch { setError("Could not reach the server. Try again."); }
    setBusy(false);
  }
  async function save() {
    if (!rows?.length) return;
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().rpc("leave_import_history", { p_org: org.id, p_rows: rows });
    setBusy(false);
    if (r.error) return setError(leaveMessage(leaveCode(r.error.message)));
    const out = r.data as { saved: number; errors: { row: number; email: string; error: string }[] };
    setRefused(out.errors ?? []);
    setNote(`Saved ${out.saved} row${out.saved === 1 ? "" : "s"}.${out.errors?.length ? ` ${out.errors.length} could not be saved.` : ""}`);
    setRows(null); setProblems([]);
    await s.reload();
  }

  return (
    <div className="space-y-3" data-testid="leave-import">
      <Msg error={error} note={note} />
      <Panel icon={FileSpreadsheet} title="Days from before the app" hint="For a business that already had vacation and sick days this year or in earlier years. Fill in a year with its yearly vacation days, bonus days, days carried forward, vacation taken and sick days. Empty cells leave that part as it is.">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Download the sheet. It lists your people.</li>
          <li>Fill in the days for each person and year: yearly vacation, bonus, carried forward, taken and sick.</li>
          <li>Upload it, check what was found, then import.</li>
        </ol>
        <a href={`/api/leave/history?orgId=${org.id}`} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold hover:border-primary/50" data-testid="im-template"><Download className="h-4 w-4" aria-hidden="true" />Download the sheet</a>
        <input ref={input} type="file" accept=".xlsx" className="sr-only" onChange={pick} aria-label="Upload the filled-in sheet" data-testid="im-file" />
        <Button className="h-11 w-full" disabled={busy} onClick={() => input.current?.click()} data-testid="im-upload"><FileSpreadsheet className="h-4 w-4" aria-hidden="true" />Upload the filled-in sheet</Button>
      </Panel>

      {rows && (
        <Panel icon={FileSpreadsheet} title={`${rows.length} row${rows.length === 1 ? "" : "s"} ready`} hint={rows.length ? "Entering a person and year again replaces what was entered before." : "Nothing in the sheet can be imported yet."} testId="im-preview">
          {rows.length > 0 && (
            <div className="max-h-72 overflow-auto rounded-xl border">
              <table className="w-full text-left text-xs"><thead className="sticky top-0 bg-muted"><tr><th className="p-2">Email</th><th className="p-2">Year</th><th className="p-2">Yearly</th><th className="p-2">Bonus</th><th className="p-2">Carried</th><th className="p-2">Taken</th><th className="p-2">Sick</th></tr></thead>
                <tbody>{rows.map((r, i) => <tr key={i} className="border-t"><td className="max-w-[10rem] truncate p-2">{r.email}</td><td className="p-2">{r.year}</td><td className="p-2">{opt(r.allowance)}</td><td className="p-2">{opt(r.bonus)}</td><td className="p-2">{opt(r.carry)}</td><td className="p-2">{fmtDays(r.vacation)}</td><td className="p-2">{fmtDays(r.sick)}</td></tr>)}</tbody></table>
            </div>
          )}
          {problems.length > 0 && <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-50" data-testid="im-problems"><b>{problems.length} row{problems.length === 1 ? "" : "s"} skipped. Fix them in the sheet and upload again.</b>{problems.slice(0, 20).map((p, i) => <p key={i}>Row {p.row}: {p.message}</p>)}</div>}
          <Button className="h-11 w-full" disabled={busy || rows.length === 0} onClick={() => void save()} data-testid="im-save">Import {rows.length} row{rows.length === 1 ? "" : "s"}</Button>
        </Panel>
      )}
      {refused.length > 0 && <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-50" data-testid="im-refused"><b>Not saved</b>{refused.map((e, i) => <p key={i}>Row {e.row}{e.email ? `, ${e.email}` : ""}: {WHY[e.error] ?? WHY.bad_row}</p>)}</div>}
    </div>
  );
}
