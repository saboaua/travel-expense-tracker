"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BookOpen, Download, FileSpreadsheet, Globe, History, Upload, Users } from "lucide-react";
import { BackLink } from "@/components/ui/page-header";
import { HeaderChip, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { AdminTitle } from "@/components/admin/AdminTitle";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CountryField } from "@/components/admin/CountryField";
import { useAccess } from "@/lib/use-access";
import { formatDate } from "@/lib/utils";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

type Preview = {
  total: number; kept: number; seenBefore: number; fresh: number;
  skipped: { missing: number; badPrice: number; duplicate: number; example: number; farOff: number };
  sample: { store: string; product: string; currency: string; price: number }[];
  shops?: { name: string; rows: number; status: "similar" | "new"; suggestion: string | null }[];
};
type Recent = { at: string; file: string; added: number; stores: { name: string; count: number }[] };
type Status = { added: number; uploads: number; lastAt: string | null; recent?: Recent[] };

/** The day and time of an upload on this device (so 6:40 PM in Aruba is not shown as the next day in UTC). */
function uploadedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatDate(iso.slice(0, 10));
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${formatDate(day)} \u00b7 ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

export default function AdminCommunityPricesPage() {
  const { role, loaded } = useAccess();
  const [status, setStatus] = useState<Status | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [country, setCountry] = useState("AW");
  const [rename, setRename] = useState<Record<string, string>>({}); // shop name in the file -> a shop the app already knows
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    fetch("/api/admin/community-import").then((r) => r.json()).then((d) => { if (d.error) setError(d.error); else setStatus(d); }).catch(() => setError("Could not load the totals."));
  }, []);
  useEffect(() => { if (role === "admin") load(); }, [role, load]);

  const send = async (f: File, mode: "preview" | "import") => {
    const body = new FormData();
    body.set("file", f);
    body.set("mode", mode);
    body.set("country", country);
    if (mode === "import" && Object.keys(rename).length) body.set("rename", JSON.stringify(rename));
    const res = await fetch("/api/admin/community-import", { method: "POST", body });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong.");
    return data;
  };
  const reset = () => { setFile(null); setPreview(null); setRename({}); if (input.current) input.current.value = ""; };
  const choose = async (f: File | null) => {
    setFile(f); setPreview(null); setRename({}); setError(null); setDone(null);
    if (!f) return;
    setBusy(true);
    try { setPreview(await send(f, "preview")); } catch (e) { setError(e instanceof Error ? e.message : "Could not read that file."); setFile(null); } finally { setBusy(false); }
  };
  const doImport = async () => {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const d = await send(file, "import");
      setDone(`${d.added.toLocaleString()} prices added.${d.seenBefore ? ` ${d.seenBefore.toLocaleString()} of them were a price that was already there, now seen by one more shopper.` : ""} Nothing was removed.`);
      reset(); load();
    } catch (e) { setError(e instanceof Error ? e.message : "Import failed."); } finally { setBusy(false); }
  };

  if (loaded && role !== "admin") return <div className="p-4 md:p-8"><Alert>Only an admin can import community prices.</Alert></div>;
  const sk = preview?.skipped;
  return (
    <div className={`${PAGE_WIDTH.form} p-4 md:p-8 pb-24 space-y-6`}>
      <BackLink href="/admin/supermarkets">Directory</BackLink>
      <AdminTitle title="Community prices import" sub="Add prices you checked, from receipts or the shelf, typed into Excel. People see them next to the prices from the app." icon={FileSpreadsheet} tone="shop" chips={status ? <StatusChip soft>{status.added.toLocaleString()} prices added</StatusChip> : undefined} />
      {error && <Alert>{error}</Alert>}
      {done && <Alert variant="success"><span data-testid="prices-done">{done}</span></Alert>}

      <Link href="/admin/supermarkets/receipts" className="flex min-h-14 items-center justify-between rounded-2xl border bg-card px-4 text-sm font-semibold hover:bg-muted" data-testid="community-receipts-link">Receipts people uploaded, to review<span aria-hidden="true">›</span></Link>

      <SetupCard icon={Globe} title="Country" help="Choose it before the file">
        <CountryField value={country} onChange={(c) => { setCountry(c); reset(); }} disabled={busy} />
      </SetupCard>

      <SetupCard icon={Users} title="So far" help="Prices added by uploads">
        <div data-testid="prices-status">
          {!status ? <p className="text-sm">Loading…</p> : (
            <p className="flex flex-wrap items-baseline gap-x-2"><span className="text-3xl font-extrabold tabular-nums">{status.added.toLocaleString()}</span><span className="text-sm text-muted-foreground">prices added by uploads{status.lastAt ? ` · last on ${formatDate(status.lastAt.slice(0, 10))}` : ""}</span></p>
          )}
        </div>
      </SetupCard>

      {!!status?.recent?.length && (
        <SetupCard icon={History} title="Recent uploads" help="The latest files you added" end={<HeaderChip>{status.recent.length}</HeaderChip>}>
          <div className="divide-y" data-testid="prices-recent">
            {status.recent.map((u) => (
              <div key={`${u.at}${u.file}`} className="space-y-0.5 py-2.5 first:pt-0 last:pb-0 text-sm" data-testid="prices-recent-row">
                <p className="text-xs text-muted-foreground">{uploadedAt(u.at)}</p>
                {u.stores.length ? <p className="font-medium">{u.stores.map((s) => `${s.name} ${s.count.toLocaleString()}`).join(" · ")}</p> : <p className="font-medium">{u.added.toLocaleString()} prices <span className="font-normal text-muted-foreground">(shops not recorded)</span></p>}
              </div>
            ))}
          </div>
        </SetupCard>
      )}

      <SetupCard icon={BookOpen} title="How to do it" help="Template and the steps" bodyClassName="space-y-3 text-sm">
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>Download the template and open it in Excel.</li>
            <li>One row per price: <b>Store</b>, <b>Product</b>, <b>Price</b>, <b>Currency</b>. Optional: Size like 330 ml, Unit for items sold by weight, and Country (AW, SR, PA) when the file has shops from more than one country.</li>
            <li>Delete the EXAMPLE rows, save as .xlsx or .csv, and choose it below.</li>
          </ol>
          <a href="/api/admin/community-import?template=1" download className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold hover:bg-muted" data-testid="prices-template"><Download className="h-4 w-4" aria-hidden="true" />Download the template</a>
          <p className="text-xs text-muted-foreground">Importing only adds. Nothing already there is changed or removed. Prices you upload show right away as Confirmed, because you checked them. Prices people share from the app get the Confirmed badge once 3 shoppers agree.</p>
      </SetupCard>

      <SetupCard icon={Upload} title="Import a file" help="Only adds prices, never removes">
          <input ref={input} type="file" accept=".xlsx,.csv" aria-label="Community prices file" data-testid="prices-file" disabled={busy} onChange={(e) => choose(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:bg-background file:px-4 file:text-sm file:font-semibold" />
          {busy && !preview && <p className="text-sm text-muted-foreground">Reading the file…</p>}
          {preview && sk && (
            <div className="space-y-3" data-testid="prices-preview">
              <dl className="divide-y rounded-xl border text-sm">
                {[["Rows in the file", preview.total], ["Will be added", preview.kept], ["Already there, counted as one more shopper", preview.seenBefore], ["New prices", preview.fresh], ["Skipped, far from the usual price for that product", sk.farOff], ["Skipped, price or currency missing or wrong", sk.badPrice], ["Skipped, no store or product", sk.missing], ["Skipped, same row twice in the file", sk.duplicate], ["Skipped, EXAMPLE rows", sk.example]].map(([l, v], i) => (
                  <div key={String(l)} className={`flex justify-between gap-3 px-3 py-2 ${i === 1 ? "font-bold" : ""}`}><dt>{l}</dt><dd className="tabular-nums">{Number(v).toLocaleString()}</dd></div>
                ))}
              </dl>
              {!!preview.shops?.length && (
                <div className="space-y-2" data-testid="prices-shops">
                  <p className="text-sm font-semibold">Shops to check</p>
                  {preview.shops.map((s) => (
                    <div key={s.name} className="space-y-1.5 rounded-xl border p-3 text-sm" data-testid="prices-shop">
                      <p className="font-medium">{s.name} <span className="font-normal text-muted-foreground">· {s.rows.toLocaleString()} prices</span></p>
                      {s.status === "similar" && s.suggestion ? (
                        rename[s.name] === s.suggestion ? (
                          <p className="flex flex-wrap items-center gap-2 text-muted-foreground">Added as {s.suggestion}.<Button type="button" variant="link" className="px-0 font-semibold" onClick={() => setRename(({ [s.name]: _gone, ...rest }) => { void _gone; return rest; })}>Keep my name</Button></p>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2"><span className="text-muted-foreground">Looks like {s.suggestion}, a shop that is already there.</span><Button variant="outline" className="h-11" data-testid="prices-shop-use" onClick={() => setRename((r) => ({ ...r, [s.name]: s.suggestion! }))}>Use {s.suggestion}</Button></div>
                        )
                      ) : <p className="text-muted-foreground">Not in the directory yet. It is added as a new shop.</p>}
                    </div>
                  ))}
                </div>
              )}
              <ul className="text-sm text-muted-foreground">{preview.sample.map((s) => <li key={`${s.store}${s.product}`}>{s.store} · {s.product} · {s.currency} {s.price.toFixed(2)}</li>)}</ul>
              <div className="flex gap-2">
                <Button variant="outline" className="h-11" disabled={busy} onClick={reset}>Cancel</Button>
                <Button className="h-11" disabled={busy} onClick={doImport} data-testid="prices-import">{busy ? "Importing…" : `Import ${preview.kept.toLocaleString()}`}</Button>
              </div>
            </div>
          )}
      </SetupCard>
    </div>
  );
}
