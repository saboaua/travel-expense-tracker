"use client";

import { BackLink, PageHeader } from "@/components/ui/page-header";
import { IconTile } from "@/components/ui/icon-tile";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Switch } from "@/components/ui/switch";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { getFix, lastFix } from "@/lib/geo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { TagCamera } from "@/components/personal/TagCamera";
import { ArrowLeft, Tag, Bookmark, Camera, Check, ChevronRight, Crosshair, Loader2, MapPin, Receipt, Repeat, Search, Square, SquareCheck, Users } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { PriceCheckForm } from "@/components/personal/PriceCheckForm";
import { useCountry } from "@/components/personal/use-country";
import { createClient } from "@/lib/supabase/client";
import { fetchAll } from "@/lib/personal/fetch-all";
import { useOnline } from "@/lib/use-online";
import { currencyOfCountry } from "@/lib/country";
import { type LatLng } from "@/lib/personal/basket";
import { distanceLabel, nearestShops, readShelfStatus, seenBy, SHELF_MESSAGE, shelfArgs, suggestedShop, type NearShop, type Shop } from "@/lib/personal/shelf-price";
import { scanShelfLabel, SHELF_SCAN_MESSAGE, type ShelfScanOutcome } from "@/lib/shelf-scan";
import { shelfGaps, type ShelfGap, type ShelfRow } from "@/lib/shelf-label";
import { parseAmount } from "@/lib/personal/quick-spend";
import { storeKey as shopKey } from "@/lib/personal/community";

/** One tag read from a photo of several, waiting for the shopper to check it. */
type Row = { id: string; product: string; size: string; price: string; sale: boolean; on: boolean; open: boolean; cutOff: boolean; check: boolean; force: boolean };
const GAP_TEXT: Record<ShelfGap, string> = { product: "Name not readable. Tap to add it", price: "Price not readable. Tap to type it", size: "Size not readable. Tap to add it", cutOff: "Tag cut off. Check the details" };
const rowOf = (r: ShelfRow, n: number): Row => ({ id: `r${Date.now()}-${n}`, product: r.product ?? "", size: r.size ?? "", price: r.price != null ? r.price.toFixed(2) : "", sale: r.sale, on: shelfGaps(r).length === 0, open: false, cutOff: r.cutOff, check: false, force: false });
const rowGaps = (r: Row): ShelfGap[] => shelfGaps({ product: r.product.trim() || null, price: parseAmount(r.price), size: r.size.trim() || null, cutOff: r.cutOff });
const sameRow = (a: Row, b: Row) => a.product.trim().toLowerCase() === b.product.trim().toLowerCase() && a.size.trim() === b.size.trim() && a.price.trim() === b.price.trim();

type Added = { product_key: string; product_name: string; size_label: string | null; currency: string; price: number; reporters: number };

/**
 * Add a price you see in a shop, for the community. Needs "Share my receipt prices" on (asked for here when it is off). The nearest shop is
 * found from the phone's position, used once and never sent or saved; the full list of shops only opens when searched.
 */
export function AddShelfPrice() {
  // The photo input lives out here, on every step, so the camera can open right when the shop is confirmed (from Scan > Shelf price labels)
  const fileRef = useRef<HTMLInputElement>(null);
  const onFile = useRef<(f: File | undefined) => void>(() => {});
  // Photographing a tag opens the in-app camera with the tag frame; the phone's own camera (the input above) is the backup
  const [cam, setCam] = useState(false);
  const openCamera = useCallback(() => setCam(true), []);
  const toNative = useCallback(() => { setCam(false); fileRef.current?.click(); }, []);
  return (
    <>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="shelf-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; onFile.current(f); }} />
      <AddShelfPriceBody openCamera={openCamera} onFile={onFile} />
      {cam && <TagCamera onPhoto={(f) => { setCam(false); onFile.current(f); }} onClose={() => setCam(false)} onFallback={toNative} />}
    </>
  );
}

function AddShelfPriceBody({ openCamera, onFile }: { openCamera: () => void; onFile: React.MutableRefObject<(f: File | undefined) => void> }) {
  const online = useOnline();
  const cn = useCountry();
  const country = cn.country;
  const [sharing, setSharing] = useState<boolean | null>(null);
  const [setupMissing, setSetupMissing] = useState(false);
  const [mine, setMine] = useState(false); // "Not now": save privately with the older form
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [places, setPlaces] = useState<Shop[]>([]);
  const [me, setMe] = useState<LatLng | null>(null);
  const [geo, setGeo] = useState<"idle" | "asking" | "denied">("idle");
  const [shop, setShop] = useState<Shop | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [find, setFind] = useState("");

  const [product, setProduct] = useState("");
  const [size, setSize] = useState("");
  const [price, setPrice] = useState("");
  const [sale, setSale] = useState(false);
  const [check, setCheck] = useState(false); // the price is far from what others reported
  const [added, setAdded] = useState<Added[]>([]);
  const [saved, setSaved] = useState(false);
  const lastKey = useRef<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanFail, setScanFail] = useState<Extract<ShelfScanOutcome, { ok: false }> | null>(null);
  const [scanned, setScanned] = useState<{ cur: string | null; basic: boolean } | null>(null); // filled from a photo: ask the shopper to check
  const [photo, setPhoto] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]); // the tags read from a photo of several
  const [savedCount, setSavedCount] = useState(1);
  const [closer, setCloser] = useState(false);

  const currency = currencyOfCountry(country) ?? "AWG";

  // Opened from Scan > Shelf price labels: the camera opens as soon as the shop is confirmed (a tap, so the browser allows it)
  const autoScan = useRef(false);
  useEffect(() => { autoScan.current = new URLSearchParams(window.location.search).get("scan") === "1"; }, []);
  const pick = (s: Shop) => {
    setShop(s);
    if (autoScan.current) { autoScan.current = false; openCamera(); }
  };

  useEffect(() => {
    (async () => {
      const sb = createClient();
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return;
      const { data, error } = await sb.from("profiles").select("share_prices").eq("id", session.user.id).single();
      if (error) { setSetupMissing(true); setSharing(false); return; }
      setSharing(data?.share_prices === true);
    })();
  }, []);

  useEffect(() => {
    if (!sharing) return;
    (async () => {
      try {
        const sb = createClient();
        const load = (withCountry: boolean) => fetchAll<{ id: string; name: string; lat: number; lng: number }>((a, b) => {
          const q = sb.from("supermarket_places").select("id, name, lat, lng");
          return (withCountry && country ? q.eq("country", country) : q).order("id").range(a, b);
        });
        const rows = await load(true).catch(() => load(false));
        setPlaces(rows.map((r) => ({ id: String(r.id), name: r.name, lat: r.lat, lng: r.lng })));
      } catch { setPlaces([]); }
    })();
  }, [sharing, country]);

  const locate = useCallback(() => {
    if (!navigator.geolocation) { setGeo("denied"); return; }
    setGeo("asking");
    void getFix({ maxAgeMs: 3 * 60 * 1000 }).then((f) => { if (f) { setMe({ lat: f.lat, lng: f.lng }); setGeo("idle"); } else setGeo("denied"); });
  }, []);
  useEffect(() => {
    if (!sharing) return;
    if (lastFix(3 * 60 * 1000)) { locate(); return; }
    navigator.permissions?.query({ name: "geolocation" }).then((s) => { if (s.state === "granted") locate(); }).catch(() => {});
  }, [sharing, locate]);

  const near = useMemo<NearShop[]>(() => (me ? nearestShops(me, places) : []), [me, places]);
  const here = useMemo(() => suggestedShop(near), [near]);
  const found = useMemo(() => {
    const q = find.trim().toLowerCase();
    return q.length < 2 ? [] : places.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 8);
  }, [find, places]);

  const turnOn = async () => {
    setBusy(true); setErr(null);
    const sb = createClient();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { setBusy(false); return; }
    const { error } = await sb.from("profiles").update({ share_prices: true }).eq("id", session.user.id);
    setBusy(false);
    if (error) return setErr("Could not turn sharing on. Please try again.");
    setSharing(true);
  };

  const refreshAdded = useCallback(async (s: Shop) => {
    const r = await createClient().rpc("my_shelf_prices", { p_store_key: shopKey(s.name) });
    if (!r.error) setAdded(((r.data ?? []) as Added[]).map((x) => ({ ...x, price: Number(x.price) })));
  }, []);

  const save = async (force = false) => {
    if (!shop) return;
    setErr(null);
    const amt = parseAmount(price);
    if (!product.trim()) return setErr("What product is it?");
    if (amt == null) return setErr("Enter the price you see.");
    if (!online) return setErr("You are offline. Connect to share a price.");
    const args = shelfArgs({ shop: shop.name, product, size, price: amt, currency, country, sale }, force);
    if (!args) return setErr("Check the product and the price.");
    setBusy(true);
    const r = await createClient().rpc("share_shelf_price", args);
    setBusy(false);
    if (r.error) return setErr(/function|schema cache|does not exist/i.test(r.error.message) ? "Adding prices is not set up yet. Ask the admin to run migration_shelf_prices.sql." : "Could not save that. Please try again.");
    const status = readShelfStatus(r.data);
    if (status === "check") { setCheck(true); return; }
    if (status !== "ok") return setErr(SHELF_MESSAGE[status]);
    lastKey.current = args.p_product_key + (sale ? "|sale" : "");
    setCheck(false); setSavedCount(1); setSaved(true);
    setProduct(""); setSize(""); setPrice(""); setSale(false); dropPhoto();
    await refreshAdded(shop);
  };

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setErr(null); setScanFail(null); setScanned(null); setSaved(false); setCheck(false);
    setPhoto((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(file); });
    setScanning(true);
    const out = await scanShelfLabel(file, currency);
    setScanning(false);
    if (!out.ok) { setScanFail(out); return; }
    // one tag fills the boxes as before; several (or more on top of a list) become rows to tick
    if (out.scans.length === 1 && rows.length === 0) {
      const sc = out.scans[0];
      if (sc.product) setProduct(sc.product);
      if (sc.price != null) setPrice(sc.price.toFixed(2));
      setSize(sc.size ?? "");
      setSale(sc.sale);
      setScanned({ cur: sc.usedCurrency, basic: !!out.basic });
      return;
    }
    const fresh = out.scans.map(rowOf);
    setRows((old) => [...old, ...fresh.filter((f) => !old.some((o) => sameRow(o, f)))]);
    setCloser(out.scans.length >= 3 && out.scans.filter((r) => r.price == null).length * 2 > out.scans.length);
    setScanned({ cur: out.scans[0]?.usedCurrency ?? null, basic: !!out.basic });
  };
  const patchRow = (id: string, patch: Partial<Row>) => setRows((old) => old.map((r) => (r.id === id ? { ...r, ...patch, ...("product" in patch || "price" in patch || "size" in patch ? { check: false, force: false } : {}) } : r)));
  const tick = (r: Row) => {
    if (!r.product.trim() || parseAmount(r.price) == null) return patchRow(r.id, { open: true });
    patchRow(r.id, { on: !r.on });
  };
  const addAll = async () => {
    if (!shop) return;
    setErr(null);
    if (!rows.some((r) => r.on)) return setErr("Tick the prices you want to add.");
    if (!online) return setErr("You are offline. Connect to share a price.");
    setBusy(true);
    const left: Row[] = [];
    let saved = 0;
    let stop: string | null = null;
    for (const r of rows) {
      if (!r.on || stop) { left.push(r); continue; }
      const amt = parseAmount(r.price);
      const args = amt == null ? null : shelfArgs({ shop: shop.name, product: r.product, size: r.size, price: amt, currency, country, sale: r.sale }, r.force);
      if (!args) { left.push({ ...r, on: false, open: true }); continue; }
      const res = await createClient().rpc("share_shelf_price", args);
      if (res.error) { stop = /function|schema cache|does not exist/i.test(res.error.message) ? "Adding prices is not set up yet. Ask the admin to run migration_shelf_prices.sql." : "Could not save that. Please try again."; left.push(r); continue; }
      const st = readShelfStatus(res.data);
      if (st === "ok") { saved++; continue; }
      if (st === "check") { left.push({ ...r, check: true, force: true, open: true }); continue; }
      stop = SHELF_MESSAGE[st]; left.push(r);
    }
    setRows(left);
    setBusy(false);
    if (saved) { setSavedCount(saved); setSaved(true); lastKey.current = null; await refreshAdded(shop); if (!left.length) dropPhoto(); }
    if (stop) setErr(stop);
    else if (left.some((r) => r.check)) setErr("Some prices are far from what others reported. Look at those tags. Tap Add again to keep them.");
  };
  onFile.current = (f) => { void onPhoto(f); };
  const dropPhoto = () => { setPhoto((old) => { if (old) URL.revokeObjectURL(old); return null; }); setScanFail(null); setScanned(null); };

  const undo = async () => {
    if (!shop || !lastKey.current) return;
    setBusy(true);
    await createClient().rpc("undo_shelf_price", { p_store_key: shopKey(shop.name), p_product_key: lastKey.current });
    lastKey.current = null;
    await refreshAdded(shop);
    setBusy(false);
  };

  if (mine) return <PriceCheckForm />;
  const head = (
    <>
      <BackLink href="/personal/groceries">Groceries</BackLink>
      <PageHeader plain icon={<IconTile tone="groceries" className="h-11 w-11"><Tag className="h-[22px] w-[22px]" /></IconTile>} title="Add a price" description={shop && sharing ? `${shop.name}` : "Share a price you see in the shop"} />
    </>
  );
  const box = `${PAGE_WIDTH.formColumn} p-4 pb-28 md:p-8`;

  if (sharing == null) return <div className={box}>{head}<div className="mt-4 h-40 animate-pulse rounded-2xl bg-muted" aria-hidden="true" /></div>;

  // Sharing is off: ask for it first
  if (!sharing) {
    return (
      <div className={box} data-testid="shelf-gate">
        {head}
        <SetupCard icon={Users} title="Turn on community sharing" help="Prices you add are shared with other shoppers" className="mt-4">
          <p className="text-sm leading-relaxed text-muted-foreground">Prices you add are shared with other shoppers, so sharing has to be on first. You can turn it off any time and delete what you shared.</p>
          <div className="space-y-1.5 text-sm">
            <p className="text-[13px] font-bold text-muted-foreground">What is shared</p>
            <p><span className="font-bold text-emerald-600">✓</span> Shop, product, size and price</p>
            <p><span className="font-bold text-emerald-600">✓</span> The month. The exact time is wiped after 2 days</p>
            <p><span className="font-bold text-red-600">✕</span> Your name, email or account</p>
            <p><span className="font-bold text-red-600">✕</span> Your position or any photo</p>
          </div>
          {err && <Alert>{err}</Alert>}
          {setupMissing && <Alert>Community prices are not set up yet. Ask the admin to run migration_shared_prices.sql.</Alert>}
          <Button type="button" onClick={turnOn} disabled={busy || setupMissing} className="h-12 w-full text-base" data-testid="shelf-turn-on">{busy ? "Turning on..." : "Turn on and continue"}</Button>
          <Button variant="ghost" type="button" onClick={() => setMine(true)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 flex min-h-11 w-full items-center justify-center text-sm font-semibold text-muted-foreground" data-testid="shelf-not-now">Not now</Button>
        </SetupCard>
        <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">After you turn it on, you go straight to the nearest shop. The same switch is in Profile, Community prices. &quot;Not now&quot; saves a price just for you.</p>
      </div>
    );
  }

  // Step 1: which shop
  if (!shop) {
    return (
      <div className={box} data-testid="shelf-shop">
        {head}
        {!choosing && here && (
          <div className="mt-4 rounded-2xl border-2 border-emerald-600 bg-card p-4" data-testid="shelf-here">
            <div className="flex items-center gap-3"><MapPin className="h-6 w-6 shrink-0 text-emerald-600" aria-hidden="true" /><div className="min-w-0 flex-1"><p className="text-[12.5px] text-muted-foreground">You are at</p><p className="truncate text-lg font-extrabold">{here.name}</p><p className="text-[12.5px] text-muted-foreground">{distanceLabel(here.km)} from you</p></div></div>
            <Button type="button" onClick={() => pick(here)} className="mt-3 h-12 w-full text-base" data-testid="shelf-here-yes">Yes, add prices here</Button>
            <Button variant="ghost" type="button" onClick={() => setChoosing(true)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border text-[15px] font-semibold hover:bg-muted" data-testid="shelf-not-here"><Repeat className="h-4 w-4" aria-hidden="true" />Choose another shop</Button>
          </div>
        )}
        {(choosing || !here) && (
          <div className="mt-4 space-y-3">
            {!me && (
              <div className="rounded-2xl border bg-card p-4 text-center">
                <p className="text-sm text-muted-foreground">{geo === "denied" ? "Allow location for this site in your browser settings, or search a shop by name." : "Find the shops closest to you. Your position is used once and is never saved or shared."}</p>
                <Button type="button" onClick={locate} disabled={geo === "asking"} className="mt-3 gap-2" data-testid="shelf-locate"><Crosshair className="h-4 w-4" aria-hidden="true" />{geo === "asking" ? "Finding you…" : "Find shops near me"}</Button>
              </div>
            )}
            {me && near.length > 0 && (
              <div className="rounded-2xl border bg-card px-4 py-1" data-testid="shelf-near">
                <p className="pt-3 text-[13px] font-bold text-muted-foreground">The {near.length} closest to you</p>
                {near.map((s) => (
                  <Button variant="ghost" key={s.id} type="button" onClick={() => pick(s)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 flex min-h-14 w-full items-center gap-3 border-t text-left first:border-t-0">
                    <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{s.name}</span><span className="text-[13px] text-muted-foreground">{distanceLabel(s.km)}</span>
                  </Button>
                ))}
              </div>
            )}
            {me && near.length === 0 && <Alert>No shops are listed near you yet. Search a shop by name.</Alert>}
            <div className="flex items-center gap-2 rounded-2xl border bg-card px-3.5"><Search className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" /><Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search another shop" aria-label="Search another shop" className="h-12 border-0 px-0 shadow-none focus-visible:ring-0" data-testid="shelf-find" /></div>
            {found.length > 0 && (
              <div className="rounded-2xl border bg-card px-4 py-1" data-testid="shelf-found">
                {found.map((s) => <Button variant="ghost" key={s.id} type="button" onClick={() => pick(s)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 flex min-h-12 w-full items-center border-t text-left text-[15px] font-semibold first:border-t-0">{s.name}</Button>)}
              </div>
            )}
            <p className="text-[13px] text-muted-foreground">The full list of shops only opens when you search.</p>
          </div>
        )}
        {!online && <p className="mt-4 text-[13px] text-muted-foreground">You are offline: a price can only be shared when you are online.</p>}
        <div className="mt-2 space-y-2.5">
          <Button variant="ghost" type="button" onClick={() => setMine(true)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto flex min-h-16 w-full items-center gap-3 rounded-xl border bg-card px-3.5 py-3 text-left hover:bg-muted" data-testid="shelf-mine">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-muted"><Bookmark className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1"><b className="block text-[15px] font-semibold leading-tight">Save just for me</b><span className="block text-[13px] text-muted-foreground">Keep a price private</span></span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Button>
          <Link href="/personal/groceries/contribute" className="flex min-h-16 w-full items-center gap-3 rounded-xl border bg-card px-3.5 py-3 hover:bg-muted" data-testid="shelf-contribute-link">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"><Receipt className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1"><b className="block text-[15px] font-semibold leading-tight">Upload many receipts</b><span className="block text-[13px] text-muted-foreground">Read overnight, shared after review</span></span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  // Step 2: the price
  const label = "mb-1.5 block text-[13px] font-bold text-foreground/80";
  return (
    <div className={box} data-testid="shelf-form">
      <Button variant="ghost" type="button" onClick={() => { setShop(null); setSaved(false); setAdded([]); setCheck(false); setErr(null); }} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 mb-4 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Change shop</Button>
      <PageHeader plain icon={<IconTile tone="groceries" className="h-11 w-11"><Tag className="h-[22px] w-[22px]" /></IconTile>} title="Add a price" description={<span data-testid="shelf-shop-name">{shop.name}</span>} />

      {saved && (
        <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200" data-testid="shelf-saved"><Check className="h-5 w-5 shrink-0" aria-hidden="true" />{savedCount > 1 ? `${savedCount} prices saved. Thank you, other shoppers will see them.` : "Price saved. Thank you, other shoppers will see it."}</div>
      )}

      {!photo && (
        <>
          <Button variant="ghost" type="button" onClick={() => openCamera()} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-400 bg-card text-[15px] font-bold text-primary" data-testid="shelf-scan"><Camera className="h-5 w-5" aria-hidden="true" />Scan the shelf labels</Button>
          <p className="mt-1.5 text-center text-[12.5px] text-muted-foreground">Up to 12 labels in one photo. 3 or 4 reads best.</p>
          {rows.length === 0 && <p className="text-center text-[12.5px] text-muted-foreground">or fill in the boxes below by hand</p>}
        </>
      )}
      {photo && (
        <div className="mt-4 space-y-3" data-testid="shelf-photo">
          <div className="relative h-28 overflow-hidden rounded-2xl bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="Your photo of the shelf label" className="h-full w-full object-cover" />
            {!scanning && <Button variant="ghost" type="button" onClick={() => openCamera()} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto absolute right-2.5 top-2.5 min-h-9 rounded-full bg-slate-900/80 px-3 text-xs font-semibold text-white" data-testid="shelf-retake">Retake</Button>}
          </div>
          {scanning && <div className="flex items-center gap-2.5 rounded-2xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-sm font-semibold text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200" role="status" data-testid="shelf-reading"><Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />Reading the label…</div>}
          {scanning && <p className="text-center text-[12.5px] text-muted-foreground">Your photo is only read. It is not saved or shared.</p>}
          {scanFail && (
            <div className="space-y-2" data-testid="shelf-scan-failed">
              <Alert>{SHELF_SCAN_MESSAGE[scanFail.reason]}{scanFail.why ? ` (${scanFail.why})` : ""}</Alert>
              {(scanFail.reason === "unreadable" || scanFail.reason === "unavailable") && <Button type="button" onClick={() => openCamera()} className="h-12 w-full">Take another photo</Button>}
              <Button type="button" variant="outline" onClick={dropPhoto} className="h-12 w-full" data-testid="shelf-type-instead">Type it in instead</Button>
            </div>
          )}
          {scanned && rows.length === 0 && (
            <div className="flex gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[13.5px] leading-snug text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100" data-testid="shelf-scan-check"><b className="shrink-0">Check</b><span>{scanned.basic ? "The AI reader was not available, so your phone read the label. It can make mistakes: check every box." : "Filled from your photo. Make sure each box matches the label."}{!scanned.basic && scanned.cur === currency ? ` The ${currency} price was used.` : ""}</span></div>
          )}
        </div>
      )}

      {rows.length > 0 && (() => {
        const complete = rows.filter((r) => rowGaps(r).length === 0).length;
        const ticked = rows.filter((r) => r.on).length;
        return (
          <div className="mt-4 space-y-3" data-testid="shelf-rows">
            <div className="flex items-center gap-3 rounded-2xl bg-muted px-3.5 py-2.5">
              <div className="min-w-0 flex-1"><p className="text-sm font-bold" data-testid="shelf-rows-count">{rows.length} label{rows.length === 1 ? "" : "s"} read</p><p className="text-[12.5px] text-muted-foreground">{complete} complete{rows.length - complete > 0 ? `, ${rows.length - complete} need a look` : ""}</p></div>
              <Button variant="ghost" type="button" onClick={() => { setRows([]); setCloser(false); setErr(null); dropPhoto(); }} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto min-h-9 rounded-full px-3 text-xs font-semibold text-muted-foreground" data-testid="shelf-rows-clear">Clear</Button>
            </div>
            {closer && <Alert data-testid="shelf-closer">Several labels were hard to read. Move closer so 3 or 4 labels fill the photo.</Alert>}
            <p className="text-[12.5px] leading-snug text-muted-foreground">Read from your photo. Tick the prices that match the tag. A price with something missing needs a look first.</p>
            <ul className="overflow-hidden rounded-2xl border bg-card" data-testid="shelf-row-list">
              {rows.map((r) => {
                const gaps = rowGaps(r);
                const lead = gaps[0];
                const ready = !gaps.includes("product") && !gaps.includes("price");
                return (
                  <li key={r.id} className={`border-t first:border-t-0 ${gaps.length ? "bg-amber-50 dark:bg-amber-500/10" : ""}`} data-testid="shelf-row">
                    <div className="flex items-start gap-2.5 px-3 py-2.5">
                      <Button variant="ghost" type="button" onClick={() => tick(r)} aria-label={r.on ? "Untick this price" : "Tick this price"} aria-pressed={r.on} className="justify-start whitespace-normal font-normal p-0 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center" data-testid="shelf-row-tick">
                        {r.on ? <SquareCheck className="h-[22px] w-[22px] text-primary" aria-hidden="true" /> : <Square className="h-[22px] w-[22px] text-muted-foreground" aria-hidden="true" />}
                      </Button>
                      <Button variant="ghost" type="button" onClick={() => patchRow(r.id, { open: !r.open })} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 min-h-11 min-w-0 flex-1 text-left" data-testid="shelf-row-open">
                        <span className="block truncate text-sm font-bold">{r.product.trim() || "Unnamed label"}</span>
                        <span className={`block text-[12.5px] ${lead && !ready ? "font-semibold text-amber-800 dark:text-amber-200" : "text-muted-foreground"}`}>{r.check ? "Far from what others reported. Look at the tag." : lead ? GAP_TEXT[lead] : r.size}{r.sale ? " · Sale" : ""}</span>
                      </Button>
                      <b className={`shrink-0 pt-1 text-[15px] tabular-nums ${gaps.includes("price") ? "text-amber-800 dark:text-amber-200" : ""}`} data-testid="shelf-row-price">{gaps.includes("price") ? "--" : parseAmount(r.price)?.toFixed(2)}</b>
                    </div>
                    {r.open && (
                      <div className="space-y-3 border-t bg-card px-3 py-3" data-testid="shelf-row-edit">
                        <div><label htmlFor={`${r.id}-p`} className={label}>Product</label><Input id={`${r.id}-p`} value={r.product} onChange={(e) => patchRow(r.id, { product: e.target.value })} maxLength={160} className="h-11" data-testid="shelf-row-product" /></div>
                        <div className="grid grid-cols-2 gap-3">
                          <div><label htmlFor={`${r.id}-pr`} className={label}>Price ({currency})</label><Input id={`${r.id}-pr`} inputMode="decimal" autoComplete="off" value={r.price} onChange={(e) => patchRow(r.id, { price: e.target.value })} className="h-11 font-bold tabular-nums" data-testid="shelf-row-priceinput" /></div>
                          <div><label htmlFor={`${r.id}-s`} className={label}>Size <span className="font-normal text-muted-foreground">(optional)</span></label><Input id={`${r.id}-s`} value={r.size} onChange={(e) => patchRow(r.id, { size: e.target.value })} maxLength={40} className="h-11" data-testid="shelf-row-size" /></div>
                        </div>
                        <div className="flex min-h-11 items-center gap-3">
                          <span className="min-w-0 flex-1 text-sm font-semibold">Sale price</span>
                          <Switch checked={r.sale} label="Sale price" onChange={() => patchRow(r.id, { sale: !r.sale })} />
                        </div>
                        <div className="flex gap-2">
                          <Button type="button" variant="outline" onClick={() => patchRow(r.id, { open: false, cutOff: false, on: ready || r.on })} className="h-11 flex-1" data-testid="shelf-row-done">Done</Button>
                          <Button type="button" variant="outline" onClick={() => setRows((old) => old.filter((x) => x.id !== r.id))} className="h-11" data-testid="shelf-row-remove">Remove</Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {err && <Alert>{err}</Alert>}
            <Button type="button" onClick={addAll} disabled={busy} className="h-12 w-full text-base" data-testid="shelf-add-all">{busy ? "Saving..." : ticked === 1 ? "Add 1 price" : `Add ${ticked} prices`}</Button>
            <Button type="button" variant="outline" onClick={() => openCamera()} className="h-11 w-full gap-2" data-testid="shelf-next"><Camera className="h-4 w-4" aria-hidden="true" />Scan the next shelf</Button>
          </div>
        );
      })()}

      {rows.length === 0 && <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="mt-4">
      <SetupCard icon={Tag} title="The price" help="Product, price and size">
        <div>
          <label htmlFor="sp-product" className={label}>Product</label>
          <Input id="sp-product" value={product} onChange={(e) => { setProduct(e.target.value); setCheck(false); }} placeholder="Smartfood popcorn white cheddar" maxLength={160} className="h-12 text-base" data-testid="shelf-product" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="sp-price" className={label}>Price ({currency})</label>
            <Input id="sp-price" inputMode="decimal" autoComplete="off" value={price} onChange={(e) => { setPrice(e.target.value); setCheck(false); }} placeholder="0.00" className="h-12 text-lg font-bold tabular-nums" data-testid="shelf-price" />
          </div>
          <div>
            <label htmlFor="sp-size" className={label}>Size <span className="font-normal text-muted-foreground">(optional)</span></label>
            <Input id="sp-size" value={size} onChange={(e) => setSize(e.target.value)} placeholder="6.75 oz" maxLength={40} className="h-12" data-testid="shelf-size" />
          </div>
        </div>
        <div className="flex min-h-12 items-center gap-3">
          <span className="min-w-0 flex-1 text-[15px] font-semibold">This is a sale price<span className="block text-[12.5px] font-normal text-muted-foreground">Sale prices are kept apart from the normal price</span></span>
          <Switch checked={sale} label="This is a sale price" testId="shelf-sale" onChange={() => setSale(!sale)} />
        </div>
        {check && (
          <Alert data-testid="shelf-check">
            <p className="font-semibold">That price is far from what other shoppers reported.</p>
            <p className="mt-1">Please look at the shelf label again. If it is right, save it anyway.</p>
            <Button type="button" variant="outline" onClick={() => save(true)} disabled={busy} className="mt-2" data-testid="shelf-save-anyway">Save anyway</Button>
          </Alert>
        )}
        {err && <Alert>{err}</Alert>}
        <Button type="submit" disabled={busy || check} className="h-12 w-full text-base" data-testid="shelf-save">{busy ? "Saving..." : "Save price"}</Button>
      </SetupCard>
      </form>}

      {added.length > 0 && (
        <SetupCard icon={Check} title="Added here today" help="Nobody is named" end={<HeaderChip>{added.length}</HeaderChip>} className="mt-4" data-testid="shelf-added">
          <ul className="divide-y">
            {added.map((a) => (
              <li key={a.product_key} className="flex min-h-12 items-center gap-2 py-1.5 text-sm" data-testid="shelf-added-row">
                <span className="min-w-0 flex-1"><b className="block truncate font-semibold">{a.product_name}{a.size_label ? ` ${a.size_label}` : ""}</b><span className="text-[12.5px] text-muted-foreground">{seenBy(a.reporters)}</span></span>
                <b className="tabular-nums"><Money amount={a.price} currency={a.currency} /></b>
              </li>
            ))}
          </ul>
          {lastKey.current && <Button variant="ghost" type="button" onClick={undo} disabled={busy} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 mt-1 flex min-h-11 w-full items-center justify-center text-sm font-semibold text-muted-foreground" data-testid="shelf-undo">Undo the last price</Button>}
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">A price counts as Confirmed once 3 shoppers saw about the same price. Nobody is named.</p>
        </SetupCard>
      )}
    </div>
  );
}
