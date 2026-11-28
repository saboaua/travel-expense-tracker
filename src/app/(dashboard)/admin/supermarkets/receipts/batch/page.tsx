"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAccess } from "@/lib/use-access";
import { formatDate } from "@/lib/utils";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

type Run = { id: string; started_at: string; finished_at: string | null; status: string; trigger: string; total: number; read: number; failed: number; prices: number; lock_until: string | null };
type Bad = { id: string; store: string | null; error: string | null; attempts: number; created_at: string };
type Status = {
  settings: { interval_days: number; paused: boolean; per_batch: number; per_day: number; keep_days: number; last_run_at: string | null };
  waiting: number; reading: number; ready: number; failed: number; stored: number; next_day: string;
  running: Run | null; runs: Run[]; attention: Bad[];
};
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Aruba" });

export default function ReceiptBatchPage() {
  const { role, loaded } = useAccess();
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [caps, setCaps] = useState({ per_batch: "", per_day: "", keep_days: "" });

  const load = useCallback(() => {
    fetch("/api/admin/receipt-batch").then((r) => r.json()).then((d) => {
      if (d.error) return setErr(d.error);
      setS(d); setErr(null);
      setCaps((c) => (c.per_batch ? c : { per_batch: String(d.settings.per_batch), per_day: String(d.settings.per_day), keep_days: String(d.settings.keep_days) }));
    }).catch(() => setErr("Could not load the batch status."));
  }, []);
  useEffect(() => { if (role === "admin") load(); }, [role, load]);
  // while a run is going the page follows it
  useEffect(() => {
    if (!s?.running) return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [s?.running, load]);

  const act = async (body: Record<string, unknown>) => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/admin/receipt-batch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) setErr(d.error || "Something went wrong.");
    } catch { setErr("Something went wrong."); }
    setBusy(false);
    setTimeout(load, body.action === "start" || body.action === "continue" ? 2500 : 0);
    load();
  };

  if (loaded && role !== "admin") return <div className="p-4 md:p-8"><Alert>Only an admin can manage batch reading.</Alert></div>;
  const run = s?.running;
  const stale = !!run && (!run.lock_until || new Date(run.lock_until).getTime() < Date.now() - 60000);
  const done = run ? run.read + run.failed : 0;
  const pct = run && run.total ? Math.min(100, Math.round((done / run.total) * 100)) : 0;

  return (
    <div className={`${PAGE_WIDTH.form} space-y-6 p-4 pb-24 md:p-8`} data-testid="batch-page">
      <BackLink href="/admin/supermarkets/receipts">Receipts to review</BackLink>
      <PageHeader title="Batch reading" description="Receipts people upload are read together overnight, on their own schedule, away from the app's daytime traffic. Nothing here needs a page left open." />
      {err && <Alert>{err}</Alert>}
      {!s && !err && <div className="h-40 animate-pulse rounded-2xl bg-muted" aria-hidden="true" />}

      {s && (
        <>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-lg">{run ? "Reading now" : s.settings.paused ? "Paused" : "Next reading"}</CardTitle></CardHeader>
            <CardContent className="space-y-3" data-testid="batch-status">
              {run ? (
                <>
                  <p className="flex items-center gap-2 text-sm font-semibold"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{done} of {run.total || s.waiting + done} receipts read{run.failed ? `, ${run.failed} need a look` : ""}</p>
                  <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
                  {stale && <p className="text-sm text-muted-foreground">The reader has not reported for a minute. If it does not move, continue it.</p>}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{s.settings.paused ? "Nothing is read while paused. Uploads keep coming in." : `${s.waiting} receipt${s.waiting === 1 ? "" : "s"} waiting. The next reading is ${formatDate(`${s.next_day}T12:00:00`)} at 03:10 Aruba time${s.settings.last_run_at ? `. The last was ${when(s.settings.last_run_at)}` : ""}.`}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {!run && <Button className="h-11" disabled={busy || s.waiting === 0 || s.settings.paused} onClick={() => act({ action: "start" })} data-testid="batch-start">Start a run now</Button>}
                {run && stale && <Button className="h-11" disabled={busy} onClick={() => act({ action: "continue" })} data-testid="batch-continue">Continue the run</Button>}
                {s.settings.paused
                  ? <Button variant="outline" className="h-11" disabled={busy} onClick={() => act({ action: "resume" })} data-testid="batch-resume">Resume</Button>
                  : <Button variant="outline" className="h-11" disabled={busy} onClick={() => act({ action: "pause" })} data-testid="batch-pause">Pause</Button>}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-lg">Right now</CardTitle></CardHeader>
            <CardContent>
              <dl className="divide-y rounded-xl border text-sm" data-testid="batch-counts">
                {[["Waiting to be read", s.waiting], ["Being read", s.reading], ["Ready to review", s.ready], ["Need attention", s.failed], ["Photos stored", s.stored]].map(([l, v]) => (
                  <div key={String(l)} className="flex justify-between gap-3 px-3 py-2"><dt>{l}</dt><dd className="font-semibold tabular-nums">{Number(v).toLocaleString()}</dd></div>
                ))}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-lg">How often</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div role="radiogroup" aria-label="Read every" className="flex gap-2">
                {[2, 3, 4].map((d) => (
                  <button key={d} type="button" role="radio" aria-checked={s.settings.interval_days === d} disabled={busy} onClick={() => act({ action: "interval", days: d })} className={`min-h-11 flex-1 rounded-xl border text-sm font-semibold ${s.settings.interval_days === d ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted"}`} data-testid={`batch-every-${d}`}>Every {d} days</button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {([["per_batch", "Per upload"], ["per_day", "Per person a day"], ["keep_days", "Keep photos (days)"]] as const).map(([k, l]) => (
                  <label key={k} className="text-xs font-semibold text-muted-foreground">{l}
                    <input inputMode="numeric" value={caps[k]} onChange={(e) => setCaps({ ...caps, [k]: e.target.value.replace(/\D/g, "") })} className="mt-1 h-11 w-full rounded-lg border bg-background px-3 text-base font-semibold text-foreground" data-testid={`batch-${k}`} />
                  </label>
                ))}
              </div>
              <Button variant="outline" className="h-11" disabled={busy} onClick={() => act({ action: "caps", per_batch: Number(caps.per_batch), per_day: Number(caps.per_day), keep_days: Number(caps.keep_days) })} data-testid="batch-save-caps">Save limits</Button>
              <p className="text-xs text-muted-foreground">These limits are separate from the AI scan allowance. Photos are always deleted when a receipt is approved or rejected, and never kept longer than the days above.</p>
            </CardContent>
          </Card>

          {s.attention.length > 0 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-lg">Needs attention</CardTitle></CardHeader>
              <CardContent>
                <ul className="divide-y rounded-xl border" data-testid="batch-attention">
                  {s.attention.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm" data-testid="batch-attention-row">
                      <span className="min-w-0 flex-1"><b className="block truncate">{b.store || `Receipt from ${formatDate(b.created_at)}`}</b><span className="text-xs text-muted-foreground">{b.error || "Could not read it"} · tried {b.attempts} times</span></span>
                      <Button variant="outline" size="sm" className="h-9" disabled={busy} onClick={() => act({ action: "retry", id: b.id })}>Try again</Button>
                      <Button variant="outline" size="sm" className="h-9" disabled={busy} onClick={() => act({ action: "reject", id: b.id })}>Reject</Button>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-lg">Past runs</CardTitle></CardHeader>
            <CardContent>
              {s.runs.length === 0 ? <p className="text-sm text-muted-foreground">No run yet.</p> : (
                <ul className="divide-y rounded-xl border text-sm" data-testid="batch-runs">
                  {s.runs.map((r) => (
                    <li key={r.id} className="flex flex-wrap justify-between gap-x-3 px-3 py-2.5"><span className="font-semibold">{when(r.started_at)}<span className="font-normal text-muted-foreground">{r.trigger === "manual" ? " · started by an admin" : ""}</span></span><span className="text-muted-foreground">{r.status === "running" ? "Running" : `${r.read} read, ${r.failed} failed, ${r.prices} prices`}</span></li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
