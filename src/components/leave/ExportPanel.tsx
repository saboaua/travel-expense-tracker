"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Field, Msg, Panel } from "@/components/leave/parts";
import { leaveMessage } from "@/lib/leave/errors";
import type { OrgState } from "@/lib/leave/use-leave";

/** Download one year as Excel or PDF. Found under Manage, for the owner, HR and people with Can export; it works only when the business has export. */
export function ExportPanel({ s }: { s: OrgState }) {
  const thisYear = Number(s.today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [busy, setBusy] = useState<"xlsx" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const on = s.features.export;

  async function download(format: "xlsx" | "pdf") {
    setBusy(format); setError(null);
    try {
      const r = await fetch("/api/leave/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orgId: s.org!.id, year, format }) });
      if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: string }; setError(j.error ?? leaveMessage(null)); }
      else {
        const blob = await r.blob();
        const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? `leave-${year}.${format}`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
    } catch { setError("Could not reach the server. Check your connection and try again."); }
    setBusy(null);
  }

  return (
    <Panel icon={Download} title="Export" hint={on ? "Days per person, vacation and sick leave for one year." : "Export is part of a business plan. Ask the admin to switch it on for this business."} testId="leave-export">
      <Msg error={error} testId="export" />
      {on && (
        <>
          <Field id="ex-year" label="Year"><Select id="ex-year" value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-12" data-testid="ex-year">{[thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map((y) => <option key={y} value={y}>{y}</option>)}</Select></Field>
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-11" disabled={busy !== null} onClick={() => void download("xlsx")} data-testid="ex-xlsx">{busy === "xlsx" ? "Preparing…" : "Excel"}</Button>
            <Button variant="outline" className="h-11" disabled={busy !== null} onClick={() => void download("pdf")} data-testid="ex-pdf">{busy === "pdf" ? "Preparing…" : "PDF"}</Button>
          </div>
        </>
      )}
    </Panel>
  );
}
