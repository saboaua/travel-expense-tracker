"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardCheck, Download, Layers, X } from "lucide-react";
import { BackLink } from "@/components/ui/page-header";
import { HeaderAction, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { AdminTitle } from "@/components/admin/AdminTitle";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/lib/use-access";
import { formatDate } from "@/lib/utils";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

type Flags = { unknownStore: boolean; farOff: number; noPrices: boolean; clean: boolean };
type Item = { id: string; store: string | null; currency: string | null; price_count: number; created_at: string; flags: Flags };
type Line = { product: string; price: number | string; unit: string | null; farOff?: boolean };
type Detail = { id: string; store: string | null; currency: string | null; url: string | null; rows: Line[] };

export default function ReceiptReviewPage() {
  const { role, loaded } = useAccess();
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/admin/receipt-uploads").then((r) => r.json()).then((d) => { if (d.error) setErr(d.error); else { setItems(d.receipts); setErr(null); } }).catch(() => setErr("Could not load the receipts."));
  }, []);
  useEffect(() => { if (role === "admin") load(); }, [role, load]);

  const show = async (id: string) => {
    if (open === id) { setOpen(null); setDetail(null); return; }
    setOpen(id); setDetail(null); setErr(null);
    const r = await fetch(`/api/admin/receipt-uploads/${id}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(d.error || "Could not open that receipt."); setOpen(null); return; }
    setDetail(d);
  };
  const post = async (url: string, body: unknown) => {
    setBusy(true); setErr(null); setNote(null);
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(d.error || "Something went wrong."); return null; }
      return d;
    } catch { setErr("Something went wrong."); return null; } finally { setBusy(false); }
  };
  const approve = async () => {
    if (!detail) return;
    const d = await post(`/api/admin/receipt-uploads/${detail.id}`, { action: "approve", store: detail.store, currency: detail.currency, rows: detail.rows.map((r) => ({ product: r.product, price: Number(r.price), unit: r.unit })) });
    if (d) { setNote(`${d.added} price${d.added === 1 ? "" : "s"} added${d.leftOut ? `, ${d.leftOut} left out as far from the usual` : ""}. Photo deleted.`); setOpen(null); setDetail(null); load(); }
  };
  const reject = async (id: string) => {
    const d = await post(`/api/admin/receipt-uploads/${id}`, { action: "reject" });
    if (d) { setNote("Receipt rejected. Photo deleted."); setOpen(null); setDetail(null); load(); }
  };
  const approveClean = async () => {
    const d = await post("/api/admin/receipt-uploads", { action: "approve-clean" });
    if (d) { setNote(`${d.receipts} receipt${d.receipts === 1 ? "" : "s"} approved, ${d.prices} prices added.${d.remaining ? " Press again for the rest." : ""}`); load(); }
  };
  const patch = (i: number, p: Partial<Line>) => setDetail((d) => (d ? { ...d, rows: d.rows.map((r, j) => (j === i ? { ...r, ...p, farOff: false } : r)) } : d));

  if (loaded && role !== "admin") return <div className="p-4 md:p-8"><Alert>Only an admin can review receipts.</Alert></div>;
  const clean = items?.filter((i) => i.flags.clean).length ?? 0;
  const look = (items?.length ?? 0) - clean;
  const input = "h-10 rounded-lg border bg-background px-2 text-sm";

  return (
    <div className={`${PAGE_WIDTH.form} space-y-5 p-4 pb-24 md:p-8`} data-testid="receipts-page">
      <BackLink href="/admin/supermarkets/community">Community prices</BackLink>
      <AdminTitle
        title="Receipts to review"
        sub="Prices read from receipts people uploaded. Approve them to add the prices to the community. The photo is deleted when you decide."
        icon={ClipboardCheck}
        tone="shop"
        chips={items ? <StatusChip soft>{items.length} to review</StatusChip> : undefined}
      />
      <div className="flex flex-wrap gap-2">
        <Link href="/admin/supermarkets/receipts/batch" className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold hover:bg-muted" data-testid="receipts-batch-link"><Layers className="h-4 w-4" aria-hidden="true" />Batch reading</Link>
        <a href="/api/admin/receipt-uploads?export=1" download className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold hover:bg-muted" data-testid="receipts-export"><Download className="h-4 w-4" aria-hidden="true" />Import file</a>
      </div>
      {err && <Alert>{err}</Alert>}
      {note && <Alert variant="success"><span data-testid="receipts-note">{note}</span></Alert>}
      {!items && !err && <div className="h-40 animate-pulse rounded-2xl bg-muted" aria-hidden="true" />}

      {items && (items.length === 0 ? <p className="rounded-2xl border p-4 text-sm text-muted-foreground" data-testid="receipts-empty">Nothing to review. Receipts show up here after the next batch reading.</p> : (
        <>
          <SetupCard icon={ClipboardCheck} title="Receipts waiting" help={<><b>{clean}</b> clean, <b>{look}</b> need a look</>} end={
            <HeaderAction disabled={busy || clean === 0} onClick={approveClean} data-testid="receipts-approve-clean">Approve {clean} clean</HeaderAction>
          }>
          <ul className="space-y-2" data-testid="receipts-list">
            {items.map((i) => (
              <li key={i.id} className="overflow-hidden rounded-2xl border bg-card" data-testid="receipt-item">
                <Button type="button" variant="ghost" onClick={() => show(i.id)} aria-expanded={open === i.id} className="h-auto min-h-14 w-full justify-start gap-3 whitespace-normal rounded-none px-3 py-2 text-left font-normal">
                  <span className="min-w-0 flex-1"><b className="block truncate text-sm">{i.store || "No shop name"}</b><span className="text-xs text-muted-foreground">{i.price_count} price{i.price_count === 1 ? "" : "s"} · {formatDate(i.created_at.slice(0, 10))}</span></span>
                  {i.flags.clean ? <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">Clean</span> : (
                    <span className="flex flex-wrap justify-end gap-1">
                      {i.flags.unknownStore && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">New shop</span>}
                      {i.flags.farOff > 0 && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">{i.flags.farOff} far off</span>}
                      {i.flags.noPrices && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">No prices</span>}
                    </span>
                  )}
                </Button>
                {open === i.id && (
                  <div className="space-y-3 border-t p-3" data-testid="receipt-detail">
                    {!detail ? <p className="text-sm text-muted-foreground">Loading…</p> : (
                      <>
                        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                          {detail.url ? <a href={detail.url} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={detail.url} alt="The receipt" className="max-h-[420px] w-full rounded-lg border object-contain" /></a> : <p className="text-sm text-muted-foreground">The photo is gone.</p>}
                          <div className="space-y-2">
                            <div className="flex gap-2">
                              <input aria-label="Shop" value={detail.store ?? ""} onChange={(e) => setDetail({ ...detail, store: e.target.value })} className={`${input} min-w-0 flex-1`} data-testid="receipt-store" />
                              <input aria-label="Currency" value={detail.currency ?? ""} maxLength={3} onChange={(e) => setDetail({ ...detail, currency: e.target.value.toUpperCase() })} className={`${input} w-20`} data-testid="receipt-currency" />
                            </div>
                            <ul className="space-y-1.5">
                              {detail.rows.map((r, n) => (
                                <li key={n} className="flex items-center gap-1.5" data-testid="receipt-line">
                                  <input aria-label="Product" value={r.product} onChange={(e) => patch(n, { product: e.target.value })} className={`${input} min-w-0 flex-1 ${r.farOff ? "border-amber-500" : ""}`} />
                                  <input aria-label="Price" inputMode="decimal" value={r.price} onChange={(e) => patch(n, { price: e.target.value })} className={`${input} w-20 text-right tabular-nums ${r.farOff ? "border-amber-500" : ""}`} />
                                  <select aria-label="Unit" value={r.unit ?? ""} onChange={(e) => patch(n, { unit: e.target.value || null })} className={`${input} w-16`}><option value="">each</option><option value="kg">kg</option><option value="lb">lb</option><option value="g">g</option></select>
                                  <Button type="button" variant="ghost" size="icon" aria-label="Remove this line" onClick={() => setDetail({ ...detail, rows: detail.rows.filter((_, j) => j !== n) })} className="text-muted-foreground"><X className="h-4 w-4" aria-hidden="true" /></Button>
                                </li>
                              ))}
                            </ul>
                            {detail.rows.some((r) => r.farOff) && <p className="text-xs text-amber-800 dark:text-amber-200">Outlined prices are far from the usual price for that product. They are left out unless you correct them.</p>}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button className="h-11" disabled={busy || !detail.rows.length} onClick={approve} data-testid="receipt-approve">Approve</Button>
                          <Button variant="outline" className="h-11" disabled={busy} onClick={() => reject(i.id)} data-testid="receipt-reject">Reject</Button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          </SetupCard>
        </>
      ))}
    </div>
  );
}
