"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CalendarPlus, CalendarX, Clock, MapPin, Phone } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useConfirm } from "@/components/ui/confirm";
import { BusinessMark } from "@/components/jobs/BusinessMark";
import { StatusPill } from "@/components/jobs/job-ui";
import { dayText, publicMessage, TRACK_WORDS, type PublicStatus } from "@/lib/jobs/booking";
import { typeOf } from "@/lib/jobs/trades";

/** The client's private page for one request: where it stands, the visit, add it to a calendar, take it back. */
export function TrackingPage({ token }: { token: string }) {
  const [s, setS] = useState<PublicStatus | null>(null);
  const [state, setState] = useState<"loading" | "gone" | "ready">("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/book/t/${token}`, { cache: "no-store" });
      if (!r.ok) return setState("gone");
      setS((await r.json()) as PublicStatus); setState("ready");
    } catch { setState((x) => (x === "loading" ? "gone" : x)); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  if (state === "loading") return <div className="mx-auto max-w-lg p-4"><div className="h-64 animate-pulse rounded-2xl bg-muted" role="status" aria-label="Loading" /></div>;
  if (state === "gone" || !s) return <div className="mx-auto max-w-lg p-4"><EmptyState icon={CalendarX} tone="documents" title="This page is not available">The link may be wrong. Ask the business to send it again.</EmptyState></div>;

  const b = s.business, words = TRACK_WORDS[s.status];
  const label = typeOf(b.trade, s.kind).label;
  const future = s.job_date > s.today && (s.status === "requested" || s.status === "scheduled");

  async function cancel() {
    if (!(await confirm({ title: "Cancel this visit?", message: `${b.name} will see that you cancelled.`, confirmLabel: "Cancel visit", cancelLabel: "Keep it", destructive: true }))) return;
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/book/t/${token}`, { method: "DELETE" });
      if (r.ok) await load(); else setError(((await r.json().catch(() => ({}))) as { error?: string; code?: string }).error ?? publicMessage("error"));
    } catch { setError("Check your connection and try again."); }
    setBusy(false);
  }

  return (
    <main className="mx-auto max-w-lg space-y-5 p-4 pb-10">
      <header className="flex items-center gap-3">
        <BusinessMark name={b.name} logo={b.logo} />
        <div className="min-w-0"><h1 className="truncate text-xl font-bold">{b.name}</h1><p className="text-sm text-muted-foreground">Your visit</p></div>
      </header>
      <section className="space-y-3 rounded-2xl border bg-card p-4" aria-label="Your request">
        <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">{label}</h2><StatusPill status={s.status} label={words.title} /></div>
        <p className="text-sm text-muted-foreground">{words.text(b.name)}</p>
        <ul className="space-y-2 text-sm">
          <li className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden />{dayText(s.job_date)}</li>
          <li className="flex items-center gap-2"><Clock className="h-4 w-4 text-muted-foreground" aria-hidden />{s.start_time.slice(0, 5)} to {s.end_time.slice(0, 5)}</li>
          {s.address && <li className="flex items-center gap-2"><MapPin className="h-4 w-4 text-muted-foreground" aria-hidden />{s.address}</li>}
        </ul>
        {s.status === "requested" && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">Not booked yet. This time is held for you until {b.name} confirms.</p>}
      </section>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-col gap-2">
        {(s.status === "scheduled" || s.status === "requested") && <a href={`/api/book/t/${token}/calendar`} className={buttonVariants({ variant: "tint" })}><CalendarPlus className="h-4 w-4" />Add to my calendar</a>}
        {b.phone && <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`} className={buttonVariants({ variant: "outline" })}><Phone className="h-4 w-4" />Call {b.name}</a>}
        {future && <Button type="button" variant="dangerOutline" disabled={busy} onClick={() => void cancel()}>Cancel this visit</Button>}
      </div>
    </main>
  );
}
