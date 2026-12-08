"use client";

import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, ImagePlus, Users } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { IconTile } from "@/components/ui/icon-tile";
import { SetupCard } from "@/components/ui/setup-card";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { compressReceiptImage } from "@/lib/compress-image";
import { formatDate } from "@/lib/utils";
import { nextReadingDay, RECEIPT_BUCKET } from "@/lib/receipt-schedule";
import { roomToUpload, sha256Hex, statusOf, uploadNote, type UploadTone } from "@/lib/receipt-upload";

type Limits = { per_batch: number; per_day: number; used_today: number; interval_days: number; last_run_at: string | null; keep_days: number };
type Row = { id: string; status: string; store: string | null; price_count: number; path: string | null; created_at: string };

const TONE: Record<UploadTone, string> = {
  wait: "bg-muted text-muted-foreground",
  work: "bg-blue-50 text-blue-800 dark:bg-blue-500/10 dark:text-blue-200",
  review: "bg-blue-50 text-blue-800 dark:bg-blue-500/10 dark:text-blue-200",
  done: "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200",
  bad: "bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-100",
};

/**
 * Upload the receipts you already have, many at once. Nothing is read now: a batch reading runs overnight every few days, an admin reviews
 * the prices, and the photos are deleted after that. Needs "Share my receipt prices" on, like adding a price.
 */
export function ContributeReceipts() {
  const [sharing, setSharing] = useState<boolean | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ total: number; done: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [setupMissing, setSetupMissing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const sb = createClient();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return;
    const prof = await sb.from("profiles").select("share_prices").eq("id", session.user.id).single();
    if (prof.error) { setSetupMissing(true); setSharing(false); return; }
    setSharing(prof.data?.share_prices === true);
    const lim = await sb.rpc("my_receipt_limits");
    if (lim.error) { setSetupMissing(true); return; }
    const l = (Array.isArray(lim.data) ? lim.data[0] : lim.data) as Limits | undefined;
    if (l) setLimits({ ...l, used_today: Number(l.used_today) || 0 });
    const list = await sb.from("receipt_uploads").select("id, status, store, price_count, path, created_at").order("created_at", { ascending: false }).limit(100);
    const got = ((list.data ?? []) as Row[]).map((r) => ({ ...r, price_count: Number(r.price_count) || 0 }));
    setRows(got);
    const paths = got.filter((r) => r.path).slice(0, 40).map((r) => r.path as string);
    if (paths.length) {
      try { // thumbnails are a nicety: the list works without them
        const signed = await sb.storage.from(RECEIPT_BUCKET).createSignedUrls(paths, 3600);
        const map: Record<string, string> = {};
        for (const s of signed.data ?? []) if (s.path && s.signedUrl) map[s.path] = s.signedUrl;
        setThumbs(map);
      } catch { setThumbs({}); }
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // while receipts are being read, the list refreshes by itself
  useEffect(() => {
    if (!rows.some((r) => r.status === "reading")) return;
    const t = setInterval(() => { void load(); }, 15000);
    return () => clearInterval(t);
  }, [rows, load]);

  const turnOn = async () => {
    setBusy(true); setErr(null);
    const sb = createClient();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { setBusy(false); return; }
    const { error } = await sb.from("profiles").update({ share_prices: true }).eq("id", session.user.id);
    setBusy(false);
    if (error) return setErr("Could not turn sharing on. Please try again.");
    setSharing(true); void load();
  };

  const upload = async (files: File[]) => {
    if (!files.length || !limits) return;
    setErr(null); setNote(null);
    const room = roomToUpload(limits);
    if (room === 0) return setErr(`You have added ${limits.per_day} receipts in the last 24 hours, the most one person can add in a day. Try again tomorrow.`);
    const chosen = files.slice(0, room);
    const sb = createClient();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return;
    setBusy(true);
    setProgress({ total: chosen.length, done: 0 });
    let added = 0, same = 0, bad = 0, stopped: string | null = null;
    for (const file of chosen) {
      try {
        const small = await compressReceiptImage(file, { maxSide: 2000, quality: 0.8 });
        if (!small.type.startsWith("image/")) { bad++; continue; }
        const hash = await sha256Hex(small);
        const ext = small.type === "image/webp" ? "webp" : small.type === "image/png" ? "png" : "jpg";
        const path = `${session.user.id}/${crypto.randomUUID()}.${ext}`;
        const res = await sb.rpc("add_receipt_upload", { p_path: path, p_hash: hash });
        if (res.error) { stopped = /function|schema cache|does not exist/i.test(res.error.message) ? "Receipts are not set up yet. Ask the admin to run migration_receipt_batches.sql." : "Could not add that receipt. Please try again."; break; }
        if (res.data === "duplicate") { same++; continue; }
        if (res.data === "limit") { stopped = "That is the most receipts one person can add in a day. Try again tomorrow."; break; }
        if (res.data === "off") { setSharing(false); stopped = "Community sharing is off. Turn it on to add receipts."; break; }
        if (res.data !== "ok") { bad++; continue; }
        const up = await sb.storage.from(RECEIPT_BUCKET).upload(path, small, { contentType: small.type });
        if (up.error) {
          // the photo did not go: take the receipt back, so nothing waits for a photo that is not there
          const row = await sb.from("receipt_uploads").select("id").eq("path", path).maybeSingle();
          if (row.data?.id) await sb.rpc("remove_my_receipt_upload", { p_id: row.data.id });
          bad++; continue;
        }
        added++;
      } catch { bad++; }
      setProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
    }
    setBusy(false); setProgress(null);
    const parts = [added ? `${added} receipt${added === 1 ? "" : "s"} added.` : "", same ? `${same} ${same === 1 ? "was" : "were"} already uploaded.` : "", bad ? `${bad} could not be added.` : "", files.length > chosen.length ? `${files.length - chosen.length} more did not fit today.` : ""].filter(Boolean);
    setNote(parts.join(" ") || null);
    if (stopped) setErr(stopped);
    await load();
  };

  const remove = async (r: Row) => {
    setErr(null);
    const sb = createClient();
    const res = await sb.rpc("remove_my_receipt_upload", { p_id: r.id });
    if (res.error) return setErr("Could not remove that. Please try again.");
    if (typeof res.data === "string" && res.data) await sb.storage.from(RECEIPT_BUCKET).remove([res.data]).catch(() => {});
    await load();
  };

  const when = useMemo(() => (limits ? formatDate(`${nextReadingDay(limits.last_run_at, limits.interval_days, new Date())}T12:00:00`) : null), [limits]);
  const room = limits ? roomToUpload(limits) : 0;

  const head = (
    <>
      <BackLink href="/personal/groceries">Groceries</BackLink>
      <PageHeader plain icon={<IconTile tone="groceries" className="h-11 w-11"><Users className="h-[22px] w-[22px]" /></IconTile>} title="Contribute receipts" />
    </>
  );
  const box = `${PAGE_WIDTH.formColumn} p-4 pb-28 md:p-8`;

  if (sharing == null) return <div className={box}>{head}<div className="mt-4 h-40 animate-pulse rounded-2xl bg-muted" aria-hidden="true" /></div>;

  if (!sharing) {
    return (
      <div className={box} data-testid="contribute-gate">
        {head}
        <SetupCard icon={Users} title="Turn on community sharing first" help="Sharing has to be on" className="mt-4" bodyClassName="space-y-3 p-4">
          <p className="text-sm leading-relaxed text-muted-foreground">Prices from your receipts are shared with other shoppers, so sharing has to be on. Only the shop, products, sizes and prices are used. Your name, card and loyalty numbers never are.</p>
          {err && <Alert>{err}</Alert>}
          {setupMissing && <Alert>Community receipts are not set up yet. Ask the admin to run migration_receipt_batches.sql.</Alert>}
          <Button type="button" onClick={turnOn} disabled={busy || setupMissing} className="h-12 w-full text-base" data-testid="contribute-turn-on">{busy ? "Turning on..." : "Turn on and continue"}</Button>
        </SetupCard>
      </div>
    );
  }

  return (
    <div className={box} data-testid="contribute">
      {head}
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground" data-testid="contribute-when">Pick the receipts you already have. They are read together{when ? ` on ${when}` : " overnight"}, an admin checks the prices, then your photos are deleted.</p>

      <input ref={fileRef} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="contribute-file" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void upload(f); }} />
      <Button type="button" onClick={() => fileRef.current?.click()} disabled={busy || !limits || setupMissing} className="mt-4 h-12 w-full gap-2 text-base" data-testid="contribute-choose"><ImagePlus className="h-5 w-5" aria-hidden="true" />Choose receipts</Button>
      <p className="mt-1.5 text-center text-[12.5px] text-muted-foreground">{limits ? `Up to ${limits.per_batch} at a time${room < limits.per_batch ? `. ${room} left today` : ""}. Photos only.` : "Photos only."}</p>
      {setupMissing && <Alert className="mt-3">Community receipts are not set up yet. Ask the admin to run migration_receipt_batches.sql.</Alert>}

      {progress && <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-sm font-semibold text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200" role="status" data-testid="contribute-progress"><Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />Adding {progress.done} of {progress.total}…</div>}
      {note && <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200" data-testid="contribute-note">{note}</div>}
      {err && <Alert className="mt-3">{err}</Alert>}

      {rows.length > 0 && (
        <SetupCard icon={ImagePlus} title="Your receipts" help={`${rows.length} so far`} className="mt-4" bodyClassName="p-0" data-testid="contribute-list">
        <ul>
          {rows.map((r) => {
            const st = statusOf(r.status);
            return (
              <li key={r.id} className="flex items-center gap-3 border-t px-3 py-2.5 first:border-t-0" data-testid="contribute-row" data-status={r.status}>
                <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md border bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {r.path && thumbs[r.path] ? <img src={thumbs[r.path]} alt="" className="h-full w-full object-cover" /> : null}
                </span>
                <span className="min-w-0 flex-1"><b className="block truncate text-sm font-semibold">{r.store || `Receipt from ${formatDate(r.created_at)}`}</b><span className="block text-[12.5px] text-muted-foreground">{uploadNote(r)}</span></span>
                {(r.status === "uploaded" || r.status === "failed") ? <Button variant="ghost" type="button" onClick={() => remove(r)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto min-h-9 rounded-full px-3 text-xs font-semibold text-muted-foreground" data-testid="contribute-remove">Remove</Button> : null}
                <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${TONE[st.tone]}`}>{st.label}</span>
              </li>
            );
          })}
        </ul>
        </SetupCard>
      )}

      <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">Only the shop, products, sizes and prices are kept. Not your name, card or loyalty number. Photos are deleted after review{limits ? `, and never kept longer than ${limits.keep_days} days` : ""}.</p>
    </div>
  );
}
