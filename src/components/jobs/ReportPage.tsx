"use client";

import { useEffect, useState } from "react";
import { CalendarDays, CalendarX, Mail, MapPin, Phone, User } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { dayText } from "@/lib/jobs/booking";
import { reportRows, reportTitle, type PublicReport } from "@/lib/jobs/report";

/** The client's page for a finished job: the business, what was done, the readings and the photos. No sign-in; the private code in the address is the key. */
export function ReportPage({ token }: { token: string }) {
  const [r, setR] = useState<(PublicReport & { photos: string[] }) | null>(null);
  const [state, setState] = useState<"loading" | "gone" | "ready">("loading");
  useEffect(() => {
    let live = true;
    void fetch(`/api/report/${token}`, { cache: "no-store" }).then(async (x) => { if (!live) return; if (!x.ok) return setState("gone"); setR((await x.json()) as PublicReport & { photos: string[] }); setState("ready"); }, () => { if (live) setState("gone"); });
    return () => { live = false; };
  }, [token]);

  if (state === "loading") return <div className="mx-auto max-w-lg p-4"><div className="h-64 animate-pulse rounded-2xl bg-muted" role="status" aria-label="Loading" /></div>;
  if (state === "gone" || !r) return <div className="mx-auto max-w-lg p-4"><EmptyState icon={CalendarX} tone="documents" title="This report is not available">The link may be wrong. Ask the business to send it again.</EmptyState></div>;

  const b = r.business, rows = reportRows(r.answers);
  return (
    <main className="mx-auto max-w-lg space-y-5 p-4 pb-10" data-testid="report-page">
      <header className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {b.has_logo ? <img src={`/api/report/${token}/logo`} alt="" className="h-12 w-12 rounded-xl border object-contain" /> : null}
        <div className="min-w-0"><h1 className="truncate text-xl font-bold">{b.name}</h1><p className="text-sm text-muted-foreground">Service report</p></div>
      </header>
      <section className="space-y-2 rounded-2xl border bg-card p-4" aria-label="The visit">
        <h2 className="text-lg font-semibold">{reportTitle(r)}</h2>
        <ul className="space-y-1.5 text-sm">
          <li className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden />{dayText(r.job_date)}</li>
          {r.asset && <li className="flex items-center gap-2"><MapPin className="h-4 w-4 text-muted-foreground" aria-hidden />{r.asset}</li>}
          {r.who && <li className="flex items-center gap-2"><User className="h-4 w-4 text-muted-foreground" aria-hidden />Done by {r.who}</li>}
        </ul>
      </section>
      {rows.length > 0 && (
        <section className="rounded-2xl border bg-card" aria-label="What was done">
          <dl className="divide-y text-sm">{rows.map((x) => <div key={x.label} className="flex gap-3 px-4 py-2.5"><dt className="w-2/5 shrink-0 text-muted-foreground">{x.label}</dt><dd className="min-w-0 flex-1 break-words font-semibold">{x.text}</dd></div>)}</dl>
        </section>
      )}
      {r.notes && <section className="rounded-2xl border bg-card p-4 text-sm" aria-label="Notes"><p className="whitespace-pre-wrap">{r.notes}</p></section>}
      {r.photos.length > 0 && (
        <section className="space-y-2" aria-label="Photos">
          <div className="grid grid-cols-2 gap-2">{r.photos.map((p) => <a key={p} href={p} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl border bg-muted">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={p} alt="Photo from the visit" className="aspect-square w-full object-cover" /></a>)}</div>
        </section>
      )}
      <footer className="space-y-1.5 rounded-2xl bg-muted/50 p-4 text-sm">
        {b.phone && <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`} className="flex items-center gap-2 font-semibold"><Phone className="h-4 w-4" aria-hidden />{b.phone}</a>}
        {b.email && <a href={`mailto:${b.email}`} className="flex items-center gap-2"><Mail className="h-4 w-4" aria-hidden />{b.email}</a>}
        {b.address && <p className="flex items-center gap-2"><MapPin className="h-4 w-4" aria-hidden />{b.address}</p>}
        {b.note && <p className="pt-1 text-muted-foreground">{b.note}</p>}
      </footer>
    </main>
  );
}
