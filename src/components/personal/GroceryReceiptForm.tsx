"use client";

import { HouseholdMark } from "@/components/personal/HouseholdMark";
import { PaidWithPicker } from "@/components/personal/PaidWithPicker";
import { BoughtIn } from "@/components/personal/BoughtIn";
import { BoughtOnline } from "@/components/personal/BoughtOnline";
import { asSite, type OnlineSite } from "@/lib/personal/online-orders";
import { useCountry } from "@/components/personal/use-country";
import { normCountry } from "@/lib/country";
import { TripPicker, useTripChoices } from "@/components/personal/TripPicker";
import { lastPaid, normPaid, normTripRef, suggestTrip, type PaidWith } from "@/lib/paid-with";
import { AiScanMeter } from "@/components/pro/AiScanMeter";
import { Select } from "@/components/ui/select";
import { Money } from "@/components/ui/money";
import { Alert } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { SetupCard } from "@/components/ui/setup-card";
import { TileButton } from "@/components/ui/TileButton";
import { AlertTriangle, Check, ShoppingCart, Receipt, Eye, Plus, Sparkles, Trash2 } from "lucide-react";
import { ReceiptCapture } from "@/components/personal/ReceiptCapture";
import { NewTypeForm } from "@/components/receipt-types/NewTypeForm";
import { useReceiptTypes } from "@/lib/use-receipt-types";
import { suggestProject } from "@/lib/personal/project-match";
import { useUsdRate } from "@/lib/personal/use-rate";
import { toUsd } from "@/lib/currencies";
import { FOOD_TYPE, isFoodName, isFoodPlace, suggestType, typeFromHistory, type ReceiptType } from "@/lib/receipt-types";
import { saveReceiptType } from "@/lib/receipt-types-data";
import { NotGroceriesBanner } from "@/components/receipt-types/NotGroceriesBanner";
import { ScanChip } from "@/components/scan/ScanChip";
import { takeQuickScan } from "@/lib/quick-scan";
import { useGroceryCategories } from "@/lib/use-categories";
import { groupByMain } from "@/lib/personal/main-categories";
import { guessGroceryCategory, normalizeItemName, storeDefaultCategory } from "@/lib/personal/grocery";
import { needsCategory, ownCategoryFor, pickCategory, shoppingSet, splitReceipt } from "@/lib/personal/item-categories";
import { fetchItemRules, fetchShoppingNames, saveItemRules } from "@/lib/personal/item-rules";
import { extractGroceryReceipt, GLARE_NOTE, howRead, scanNote, type LateUpdate } from "@/lib/receipt-extract";
import { useCurrencies } from "@/lib/use-currencies";
import { formatCurrency, todayISO } from "@/lib/utils";
import { fetchReceiptBundle, itemsWithWaiting, overviewKey, receiptKey, type Overview, type ReceiptBundle } from "@/lib/offline-grocery";
import { browserBlobs, browserKv, loadWithCache } from "@/lib/offline-store";
import { browserOutbox, newId } from "@/lib/outbox";
import { isRowSave, makeRowApi, saveRow, waitingParents } from "@/lib/row-outbox";
import { currencyForStore, itemName } from "@/lib/personal/price-notes";
import { dollarCall, homeCurrency } from "@/lib/personal/currency-guess";
import { AWG_PER_USD } from "@/lib/personal/dashboard";
import { isMissingColumn } from "@/lib/columns";
import { OfflineNotice } from "@/components/OfflineNotice";
import { PAGE_WIDTH } from "@/components/layout/PageShell";


type Row = { key: string; name: string; quantity: string; unit_price: string; line_total: string; category: string; unit: string; flag?: string; alt?: number; confirmed?: boolean; sorted?: boolean; notWeighed?: boolean };
const uid = () => Math.random().toString(36).slice(2);
const money = (s: string) => {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

const NEW_CATEGORY = "__new_category__";

export function GroceryReceiptForm({ receiptId, area, typeId: typeProp }: { receiptId?: string; area?: "shopping" | "other"; typeId?: string }) {
  const router = useRouter();
  const currencies = useCurrencies();
  // The receipt loader reads the latest list without reloading (and wiping edits) when the list arrives
  const currenciesRef = useRef(currencies);
  currenciesRef.current = currencies;
  const groceryCategories = useGroceryCategories();
  const categoryNames = useMemo(() => groceryCategories.map((c) => c.name), [groceryCategories]);
  /** Map a guessed/scanned category onto the admin-managed list (falls back to Other, then the first). */
  // Opened as Shopping (?area=shopping): lines that cannot be placed start as Shopping instead of Other
  // A receipt belongs to Shopping when opened from the Shopping pages (or the older ?area=shopping link), or when it was saved there
  const [asShopping, setAsShopping] = useState(area === "shopping");
  useEffect(() => { if (new URLSearchParams(window.location.search).get("area") === "shopping") setAsShopping(true); }, []);
  const { types, missing, reload: reloadTypes } = useReceiptTypes();
  // your own categories (Other > New type) are choices for every line, so a supermarket receipt can send pet food to Pets
  const ownNames = useMemo(() => types.map((t) => t.name).filter((n) => !categoryNames.some((c) => c.toLowerCase() === n.toLowerCase())), [types, categoryNames]);
  const [newFor, setNewFor] = useState<string | null>(null);
  const ownMap = useMemo(() => new Map(ownNames.map((n) => [n.toLowerCase(), n] as const)), [ownNames]);
  const [typeId, setTypeId] = useState<string | null>(typeProp ?? null);
  const rtype = types.find((t) => t.id === typeId) ?? null;
  // A receipt of your own type has plain lines: the type is the category, so no grocery categories, sorting or remembered choices
  const typed = !!typeId;
  // After a scan read as Groceries: a receipt that looks like something else (a massage, a clinic) is offered a better home. Nothing moves without a tap.
  const [nudge, setNudge] = useState<{ pick: string; why: string } | null>(null);
  // Your active home projects: a new receipt can be filed as one expense of a project (pool material -> Pool) instead of Groceries or Shopping
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [autoNote, setAutoNote] = useState<string | null>(null);
  useEffect(() => {
    if (receiptId) return;
    void createClient().from("personal_projects").select("id, name").eq("kind", "home_project").eq("status", "active").order("created_at", { ascending: false }).limit(50)
      .then(({ data }) => setProjects(((data ?? []) as { id: string; name: string }[])));
  }, [receiptId]);
  const BACK = typeId ? `/personal/types/${typeId}` : asShopping ? "/personal/shopping" : "/personal/groceries";
  const allowed = (c: string) => {
    const hit = categoryNames.find((n) => n.toLowerCase() === c.toLowerCase()) ?? ownNames.find((n) => n.toLowerCase() === c.toLowerCase()) ?? ownCategoryFor(c, ownNames) ?? undefined;
    const shop = asShopping ? categoryNames.find((n) => n.toLowerCase() === "shopping") : undefined;
    if (shop && (!hit || hit.toLowerCase() === "other")) return shop;
    return hit ?? categoryNames.find((n) => n.toLowerCase() === "other") ?? categoryNames[0] ?? c;
  };
  // Your own category choices (this product is always this category) and which categories count as shopping
  const rulesRef = useRef<Map<string, string>>(new Map());
  const [shop, setShop] = useState<Set<string>>(() => shoppingSet());
  const [remember, setRemember] = useState(true);
  useEffect(() => {
    const sb = createClient();
    fetchItemRules(sb).then((m) => { rulesRef.current = m; });
    fetchShoppingNames(sb).then(setShop);
  }, []);
  /** A line's category: your own choice for this product, else the guess */
  const sortLine = (name: string, guess: string) => allowed(pickCategory(normalizeItemName(name), guess, rulesRef.current));
  const [store, setStore] = useState("");
  const [date, setDate] = useState(todayISO());
  const [currency, setCurrency] = useState("USD");
  const { rate: usdRate } = useUsdRate(currency);
  // Where it was bought: its prices go to that country's community. The budget does not look at it.
  const here = useCountry();
  const [boughtIn, setBoughtIn] = useState<string | null>(null);
  const countryChosen = useRef(false);
  const hadCountry = useRef(false);
  // Online orders: the site and when it arrives. An online receipt has no country.
  const [onlineSite, setOnlineSite] = useState<OnlineSite | null>(null);
  const [arrivesOn, setArrivesOn] = useState("");
  const hadOnline = useRef(false);
  const hadCheck = useRef(false); // read from an email: saving it means it has been looked at
  useEffect(() => { if (!receiptId && here.ready && !countryChosen.current) setBoughtIn(normCountry(here.country)); }, [receiptId, here.ready, here.country]);
  const [total, setTotal] = useState("");
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [existingPath, setExistingPath] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [incoming, setIncoming] = useState<File | null>(null);
  // "Add by hand": no photo step, for when the camera or the scan does not work
  const [manual, setManual] = useState(false);
  // ?manual=1 opens the form straight on adding by hand (the Free way to add an online order)
  useEffect(() => { if (!receiptId && new URLSearchParams(window.location.search).get("manual") === "1") { setManual(true); setRows((rs) => (rs.length ? rs : [blankRow()])); } }, [receiptId]); // eslint-disable-line react-hooks/exhaustive-deps -- opens the form on a blank row once, when it opens
  // "Just keeping the prices": a receipt for something you did not pay for. Its items feed the Price tracker, but it is never counted as spending.
  const [paidWith, setPaidWith] = useState<PaidWith | null>(null);
  const paidTouched = useRef(false);
  const [tripRef, setTripRef] = useState<string | null>(null);
  const tripTouched = useRef(false);
  const trips = useTripChoices();
  const suggestedTrip = useMemo(() => suggestTrip(trips, date)?.ref ?? null, [trips, date]);
  // A new receipt starts with your last card and the trip that was on that day; an old one keeps what it has
  const wasSaved = useRef(false);
  useEffect(() => {
    if (receiptId || wasSaved.current) return;
    const shopping = area === "shopping" || new URLSearchParams(window.location.search).get("area") === "shopping";
    setPaidWith((p) => p ?? (shopping ? lastPaid() : "debit"));
    // shopping: the default chosen for online orders, when there is one
    if (shopping) void createClient().from("online_order_prefs").select("paid_with").maybeSingle().then(({ data }) => { const v = normPaid((data as { paid_with?: string } | null)?.paid_with); if (v) setPaidWith((p) => (paidTouched.current ? p : v)); });
  }, [receiptId, area]);
  useEffect(() => { if (!receiptId && !tripTouched.current) setTripRef(suggestedTrip); }, [receiptId, suggestedTrip]);
  const [pricesOnly, setPricesOnly] = useState(false);
  const wasPricesOnly = useRef(false);
  const [household, setHousehold] = useState(false);
  const wasPaid = useRef(false);
  const wasArea = useRef(false);
  const wasTrip = useRef(false);
  // Currency per store: the one used last at that shop is filled in until you choose your own
  const knownReceipts = useRef<{ store: string; currency: string; purchase_date: string }[]>([]);
  const currencyChosen = useRef(false);
  // Where you live: a "$" with no code means the local currency there. Asked once, never guessed silently.
  const homeRef = useRef<string | null>(null);
  const [dollarAsk, setDollarAsk] = useState<{ suggest: string; was: string } | null>(null);
  const [currencyNote, setCurrencyNote] = useState<{ text: string; undo: string | null; tone: "good" | "info" | "warn" } | null>(null);
  const [knownLoaded, setKnownLoaded] = useState(false);
  useEffect(() => { if (new URLSearchParams(window.location.search).get("manual") === "1") { setManual(true); setRows((rs) => (rs.length ? rs : [{ key: uid(), name: "", quantity: "1", unit_price: "", line_total: "", category: "Other", unit: "" }])); } }, []);

  // The store you type brings back the currency used there last time, until you pick one yourself
  useEffect(() => {
    if (receiptId || currencyChosen.current || !knownLoaded) return;
    const c = currencyForStore(knownReceipts.current, store);
    if (c && currencies.some((x) => x.code === c)) setCurrency(c);
  }, [store, knownLoaded, currencies, receiptId]);

  // New receipt: default to the currency of the latest receipt. Edit: load everything.
  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession(); // read from the phone, so it works offline
      const owner = session?.user.id;
      if (!owner) return;
      if (!receiptId) {
        // Default to the currency most used on the receipts already saved
        const saved = await browserKv.get<Overview>(overviewKey(owner)).catch(() => null);
        const latest = saved?.value.receipts[0]?.currency;
        knownReceipts.current = saved?.value.receipts ?? [];
        if (latest) setCurrency(latest);
        setKnownLoaded(true);
        // Your home place picks the starting currency when there are no receipts yet (Aruba: AWG, not USD)
        void (async () => {
          const { data, error: err } = await supabase.from("profiles").select("home_country").eq("id", owner).single();
          if (isMissingColumn(err) || err) return;
          homeRef.current = (data as { home_country?: string | null } | null)?.home_country ?? null;
          const hc = homeCurrency(homeRef.current);
          if (hc && !latest && !currencyChosen.current && currenciesRef.current.some((x) => x.code === hc)) setCurrency(hc);
        })().catch(() => {});
        return;
      }
      const res = await loadWithCache<ReceiptBundle>(browserKv, receiptKey(owner, receiptId), () => fetchReceiptBundle(supabase, receiptId));
      const waiting = (await browserOutbox.list().catch(() => [])).filter((i) => i.userId === owner);
      const w = waiting.find((i) => i.id === receiptId && isRowSave(i) && i.table === "grocery_receipts");
      if (!res.ok && !w) return setError("Could not open this receipt. Open it once while online.");
      setSavedAt(res.ok && res.fromCache ? res.savedAt : null);
      const head = { ...(res.ok ? res.data.receipt : {}), ...(w && isRowSave(w) ? { ...w.row, ...(w.path !== undefined ? { receipt_path: w.path } : {}) } : {}) } as Partial<ReceiptBundle["receipt"]>;
      setStore(head.store ?? "");
      setDate(head.purchase_date ?? todayISO());
      setCurrency(head.currency ?? "USD");
      { const c = normCountry((head as { country?: string | null }).country); setBoughtIn(c); countryChosen.current = true; hadCountry.current = !!c; }
      { const h = head as { online_site?: string | null; arrives_on?: string | null }; setOnlineSite(asSite(h.online_site)); setArrivesOn(h.arrives_on ?? ""); hadOnline.current = !!asSite(h.online_site); hadCheck.current = (head as { needs_check?: boolean | null }).needs_check === true; }
      setTotal(String(head.total ?? ""));
      setNotes(head.notes || "");
      setPricesOnly(head.prices_only === true);
      wasSaved.current = true;
      if (head.area === "shopping") setAsShopping(true);
      if (head.area === "other" && (head as { type_id?: string | null }).type_id) setTypeId((head as { type_id?: string | null }).type_id ?? null);
      wasArea.current = head.area === "shopping" || head.area === "other";
      wasPaid.current = !!normPaid(head.paid_with);
      wasTrip.current = !!normTripRef(head.trip_ref);
      setPaidWith(normPaid(head.paid_with));
      setTripRef(normTripRef(head.trip_ref));
      wasPricesOnly.current = head.prices_only === true;
      currencyChosen.current = true;
      setExistingPath(head.receipt_path ?? null);
      setRows(
        itemsWithWaiting(receiptId, res.ok ? res.data.items : [], waiting).map((it) => ({
          key: it.id,
          name: it.name,
          quantity: String(Number(it.quantity)),
          unit_price: String(it.unit_price),
          line_total: String(it.line_total),
          category: it.category,
          unit: it.unit || "",
        }))
      );
      if (head.receipt_path) {
        const kept = await browserBlobs.get(`receipts/${head.receipt_path}`).catch(() => null);
        if (kept) setPreview(URL.createObjectURL(kept));
        else if (navigator.onLine) {
          const { data: signed } = await supabase.storage.from("receipts").createSignedUrl(head.receipt_path, 3600);
          if (signed?.signedUrl) setPreview(signed.signedUrl);
        }
      }
    })();
  }, [receiptId]);

  // Photo sent here by Scan or Upload on the dashboard: show it and read it once the categories are known
  const quickHandled = useRef(false);
  useEffect(() => {
    if (receiptId || quickHandled.current || categoryNames.length === 0) return;
    quickHandled.current = true;
    if (new URLSearchParams(window.location.search).get("quick") !== "1") return;
    // The photo goes to the crop step first, then is read, the same as a photo picked on this screen
    takeQuickScan(typeProp ? `type:${typeProp}` : area === "shopping" || new URLSearchParams(window.location.search).get("area") === "shopping" ? "shopping" : "grocery").then((f) => { if (f) setIncoming(f); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, guarded by quickHandled
  }, [categoryNames.length]);

  const blankRow = (): Row => ({ key: uid(), name: "", quantity: "1", unit_price: "", line_total: "", category: allowed("Other"), unit: "" });
  // Keys of the rows made by the latest scan, so a late suggestion lands on the right row even after edits or deletes
  const scanKeys = useRef<string[]>([]);
  const [onlyCheck, setOnlyCheck] = useState(false);
  const [witness, setWitness] = useState(false); // the on-device reader compared its prices with the AI's
  const [secondLook, setSecondLook] = useState(0); // rows where the AI's second look read another price
  const scanId = useRef(0);

  /** Suggestions that arrive after the rows are on screen: they are attached to rows, never applied. */
  const applyLate = (id: number, u: LateUpdate) => {
    if (id !== scanId.current) return; // a newer scan replaced these rows
    setRows((rs) => rs.map((r) => {
      const i = scanKeys.current.indexOf(r.key);
      if (i < 0) return r;
      if (u.agree.includes(i) && !u.flags[i]) return { ...r, confirmed: true };
      if (!u.flags[i] && u.alts[i] == null) return r;
      return { ...r, flag: r.flag ?? u.flags[i], alt: r.alt ?? u.alts[i], confirmed: false };
    }));
    if (u.from === "ocr") setWitness(true);
    if (u.from === "ai") setSecondLook(Object.keys(u.alts).length);
    const n = Object.keys(u.flags).length;
    const extra = [u.glare ? GLARE_NOTE : "", n > 0 ? `${n} ${n === 1 ? "price looks" : "prices look"} uncertain.` : "", ...u.issues].filter(Boolean).join(" ");
    if (extra) setNote((cur) => (cur ? `${cur} ${extra}` : extra));
  };

  /** Looks at the store and the lines: if they point to one of your types, the banner offers it. */
  const suggestHome = async (storeName: string, names: string[]) => {
    let hit = null as { id: string; name: string } | null; let why = "";
    // A restaurant or fast food receipt goes to Food & dining by itself, and the type is made on the spot if it is not there yet
    if (isFoodPlace(storeName)) {
      let food = types.find((t) => isFoodName(t.name)) ?? null;
      if (!food && !missing) {
        const made = await saveReceiptType(createClient(), { name: FOOD_TYPE, icon: "utensils", color: "#ca8a04", show_in_budget: true, monthly_limit: null });
        if (made.id) { food = { id: made.id, name: FOOD_TYPE } as ReceiptType; reloadTypes(); }
      }
      if (food) { setTypeId(food.id); setAsShopping(false); setProjectId(null); setNudge(null); setAutoNote(`Filed under ${food.name}, because ${storeName} is a food place. Change it in "Shows up in" if this one is different.`); return; }
    }
    try {
      const { data } = await createClient().from("grocery_receipts").select("store, type_id, area").eq("area", "other").limit(500);
      const past = typeFromHistory(storeName, (data ?? []) as { store?: string | null; type_id?: string | null; area?: string | null }[], types);
      // A store you already filed under one of your types goes there by itself; the line under the title says so and the list below changes it
      if (past) { setTypeId(past.id); setAsShopping(false); setProjectId(null); setNudge(null); setAutoNote(`Filed under ${past.name}, like your earlier ${storeName} receipts. Change it in "Shows up in" if this one is different.`); return; }
    } catch { /* offline: the words on the receipt still work */ }
    if (!hit) { const k = suggestType(storeName, names, types); if (k) { hit = k; why = "The store and the items point to a different kind of receipt."; } }
    if (hit) return setNudge({ pick: hit.id, why });
    const proj = suggestProject(storeName, names, projects);
    setNudge(proj ? { pick: `project:${proj.id}`, why: `The store and the items look like your ${proj.name} project.` } : null);
  };

  const scan = async (f: File) => {
    setScanning(true);
    setNote(null);
    setCurrencyNote(null);
    setDollarAsk(null);
    const id = ++scanId.current;
    setWitness(false);
    setSecondLook(0);
    setOnlyCheck(false);
    try {
      const r = await extractGroceryReceipt(f, { currency, categories: categoryNames }, (u) => applyLate(id, u));
      if (r.store && !store) setStore(r.store);
      if (!typeId && !asShopping && !receiptId) void suggestHome(r.store || store, r.items.map((it) => it.name));
      if (r.date) setDate(r.date);
      if (r.total != null) setTotal(r.total.toFixed(2));
      const known = (c: string) => currencies.some((x) => x.code === c);
      const homeCur = homeCurrency(homeRef.current);
      if (r.currency && r.currency !== currency && known(r.currency)) {
        setCurrency(r.currency);
        setCurrencyNote({ text: `Currency set to ${r.currency} because the receipt says ${r.currency}. Amounts were not changed.`, undo: currency, tone: "info" });
      } else if (r.currency && homeCur && r.currency !== homeCur && r.currency === currency) {
        setCurrencyNote({ text: `This receipt says ${r.currency}, so it is kept in ${r.currency === "USD" ? "dollars" : r.currency}.`, undo: null, tone: "info" });
      } else {
        const call = dollarCall({ bareDollar: r.bareDollar, home: homeRef.current, formCurrency: currency, storeCurrency: currencyForStore(knownReceipts.current, r.store || store) });
        if (call.kind === "apply" && known(call.currency)) {
          setCurrency(call.currency);
          setCurrencyNote({ text: `Currency set to ${call.currency}, the one you used at ${r.store || store} before. Amounts were not changed.`, undo: currency, tone: "good" });
        } else if (call.kind === "ask" && known(call.suggest)) setDollarAsk({ suggest: call.suggest, was: currency });
        else if (call.kind === "hint") setCurrencyNote({ text: "Only a $ is printed, so I cannot tell which dollar. Set your home place in Profile and I can tell next time.", undo: null, tone: "warn" });
      }
      const made: Row[] = r.items.map((it) => ({
        key: uid(),
        name: it.name,
        quantity: String(it.quantity),
        unit_price: it.unit_price.toFixed(2),
        line_total: it.line_total.toFixed(2),
        category: sortLine(it.name, it.category === "Other" ? storeDefaultCategory(r.store || store) ?? "Other" : it.category),
        unit: it.unit || "",
        flag: it.flag,
        alt: it.alt,
      }));
      scanKeys.current = made.map((m) => m.key);
      // Nothing readable: a blank row is ready so the items can be typed in straight away
      setRows(made.length > 0 ? made : [blankRow()]);
      setNote(
        r.items.length > 0
          ? `Read ${r.items.length} items (${howRead(r)}). ${scanNote(r) ? `${scanNote(r)} ` : ""}Check names and prices before saving.`
          : "No items could be read. Type them in below, or save just the total."
      );
    } catch {
      scanKeys.current = [];
      setRows((rs) => (rs.length > 0 ? rs : [blankRow()]));
      setNote("Could not read this receipt. Type the items in below, or save just the total.");
    } finally {
      setScanning(false);
    }
  };

  // Changing a price, quantity or amount settles that row's warning: the person has just looked at it
  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => {
    if (r.key !== key) return r;
    const edited = ("quantity" in patch || "unit_price" in patch || "line_total" in patch) && !("flag" in patch);
    return { ...r, ...patch, ...(edited ? { flag: undefined, alt: undefined } : {}) };
  }));


  const settle = (key: string) => update(key, { flag: undefined, alt: undefined, confirmed: true });
  const takeAlt = (r: Row) => {
    if (r.alt == null) return;
    const q = money(r.quantity) > 0 ? money(r.quantity) : 1;
    update(r.key, { line_total: r.alt.toFixed(2), unit_price: r2(r.alt / q).toFixed(2), flag: undefined, alt: undefined, confirmed: true });
  };

  // Keep qty x unit = line total in sync while editing
  const setQty = (r: Row, v: string) => update(r.key, { quantity: v, line_total: String(r2(money(v) * money(r.unit_price))) });
  const setUnit = (r: Row, v: string) => update(r.key, { unit_price: v, line_total: String(r2(money(r.quantity) * money(v))) });
  const setLine = (r: Row, v: string) => update(r.key, { line_total: v, unit_price: money(r.quantity) > 0 ? String(r2(money(v) / money(r.quantity))) : r.unit_price });

  const itemsSum = useMemo(() => r2(rows.reduce((s, r) => s + money(r.line_total), 0)), [rows]);
  // "This price equals the extra amount" is about the whole receipt: it goes once the items add up to the total
  useEffect(() => {
    const tot = money(total);
    if (tot <= 0 || Math.abs(itemsSum - tot) > Math.max(0.05, tot * 0.003)) return;
    setRows((rs) => (rs.some((r) => r.flag?.startsWith("This price equals the extra amount")) ? rs.map((r) => (r.flag?.startsWith("This price equals the extra amount") ? { ...r, flag: undefined, alt: undefined } : r)) : rs));
  }, [itemsSum, total]);
  const diff = r2(money(total) - itemsSum);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!store.trim()) return setError("Enter the store name.");
    const totalNum = total ? money(total) : itemsSum;
    if (!(totalNum >= 0)) return setError("Enter a valid total.");
    // A line with a price but no name is kept as Item 1, 2, 3 (some receipts only say "1 ITEM")
    const clean = rows.map((r, i) => ({ ...r, name: itemName(r.name, i + 1), keep: !!r.name.trim() || money(r.unit_price) > 0 || money(r.line_total) > 0 })).filter((r) => r.keep);
    if (clean.some((r) => !(money(r.quantity) > 0))) return setError("Every item needs a quantity above zero.");

    setSaving(true);
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      const owner = session?.user.id;
      if (!owner) throw new Error("Sign in again to save.");

      // Filed under a project: one expense of that project with the photo, in the same table the project page reads
      if (projectId && !receiptId) {
        const rate = currency === "USD" ? 1 : Number(usdRate);
        if (!(rate > 0)) throw new Error("The exchange rate to USD is not ready. Try again in a moment.");
        const parents = await waitingParents(browserOutbox, [projectId]);
        const expense = { merchant: store.trim() || null, amount: totalNum, currency, exchange_rate: rate, amount_usd: toUsd(totalNum, rate), category: "Materials", expense_date: date, notes: notes.trim() || null, ...(paidWith ? { paid_with: paidWith } : {}), project_id: projectId };
        await saveRow({
          api: makeRowApi(supabase), store: browserOutbox, userId: owner, table: "personal_expenses", id: undefined, row: expense,
          file, fileColumn: "receipt_path", bucket: "receipts", folder: `personal/${projectId}`, currentPath: null,
          dependsOn: parents, waiting: null,
          keep: (path, blob) => browserBlobs.put(`receipts/${path}`, blob),
          label: expense.merchant || "Receipt", summary: "Project expense \u00b7 new",
        });
        router.push(`/personal/projects/${projectId}`);
        router.refresh();
        return;
      }

      // Only sent when it matters, so a database without the price-notes migration still saves the receipt
      const head = { store: store.trim(), purchase_date: date, total: totalNum, currency, notes: notes.trim() || null, ...(pricesOnly || wasPricesOnly.current ? { prices_only: pricesOnly } : {}), ...(household ? { household: true } : {}), ...(asShopping || typeId || wasArea.current ? { area: typeId ? "other" : asShopping ? "shopping" : "groceries", type_id: typeId } : {}), ...(paidWith || wasPaid.current ? { paid_with: paidWith } : {}), ...(tripRef || wasTrip.current ? { trip_ref: tripRef } : {}) };
      // Online: the site and arrival date are saved and there is no country. In a shop: a country, and any old online mark is cleared.
      const withCountry = onlineSite
        ? { ...head, online_site: onlineSite, arrives_on: arrivesOn || null, ...(hadCountry.current ? { country: null } : {}), ...(hadCheck.current ? { needs_check: false } : {}) }
        : { ...head, ...(hadOnline.current ? { online_site: null, arrives_on: null } : {}), ...(boughtIn || hadCountry.current ? { country: boughtIn } : {}), ...(hadCheck.current ? { needs_check: false } : {}) };
      // The items are made here, with their own ids, and replace the receipt's items when it is sent
      const children = {
        table: "grocery_items",
        fk: "receipt_id",
        rows: clean.map((r) => ({
          id: newId(),
          user_id: owner,
          name: r.name.trim(),
          normalized_name: normalizeItemName(r.name),
          category: typed ? rtype?.name ?? "Other" : r.category,
          quantity: money(r.quantity),
          unit_price: money(r.unit_price),
          line_total: money(r.line_total),
          ...(r.unit ? { unit: r.unit } : {}),
        })),
      };
      const waitingList = await browserOutbox.list().catch(() => []);
      const send = (row: typeof head) => saveRow({
        api: makeRowApi(supabase), store: browserOutbox, userId: owner, table: "grocery_receipts", id: receiptId, row, children,
        file, fileColumn: "receipt_path", bucket: "receipts", folder: "personal/groceries", currentPath: existingPath,
        waiting: waitingList.find((i) => i.id === receiptId) ?? null,
        keep: (path, blob) => browserBlobs.put(`receipts/${path}`, blob),
        label: head.store, summary: `Grocery receipt · ${receiptId ? "changed" : "new"}`,
      });
      // A database without migration_receipt_country.sql still saves the receipt, just without the country
      const saved = await send(withCountry).catch((e: unknown) => { if (withCountry !== head && (isMissingColumn(e as { code?: string; message?: string }) || /latest migration/i.test((e as Error)?.message ?? ""))) return send(head); throw e; });
      // Lines the person sorted by hand are remembered for next time
      if (remember && !typed) await saveItemRules(supabase, owner, clean.filter((r) => r.sorted && r.category !== "Other").map((r) => ({ normalized_name: normalizeItemName(r.name), category: r.category })));
      // A receipt that is still waiting has no page of its own yet, so go to the list, where it shows as waiting
      router.push(saved.queued && !receiptId ? BACK : `${BACK}/${saved.id}`);
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save.");
      setSaving(false);
    }
  };

  return (
    <div className={`${PAGE_WIDTH.formColumn} p-4 md:p-8 pb-28`}>
      <BackLink href={receiptId ? `${BACK}/${receiptId}` : BACK}>{receiptId ? "Receipt" : asShopping ? "Shopping" : "Groceries"}</BackLink>
      {!receiptId && (
        <div className="mb-4 empty:hidden">
          <ScanChip currentKey={typeId ? `type:${typeId}` : asShopping ? "shopping" : "grocery"} label={rtype ? `${rtype.name} \u00b7 Personal` : asShopping ? "Shopping \u00b7 Personal" : "Groceries \u00b7 Personal"} />
        </div>
      )}
      {nudge && !typeId && !asShopping && !projectId && (
        <NotGroceriesBanner key={nudge.pick} types={types} projects={projects} pick={nudge.pick} why={nudge.why} onKeep={() => setNudge(null)} onMove={(c) => { setNudge(null); if (c.startsWith("project:")) { setProjectId(c.slice(8)); setAsShopping(false); setTypeId(null); } else if (c === "shopping") setAsShopping(true); else { setTypeId(c); setProjectId(null); } }} />
      )}
      <PageHeader plain icon={<TileButton id="groceries" icon={ShoppingCart} tone="groceries" />} title={receiptId ? (rtype ? `Edit ${rtype.name.toLowerCase()} receipt` : asShopping ? "Edit shopping receipt" : "Edit grocery receipt") : manual ? "Add receipt by hand" : rtype ? `Add ${rtype.name.toLowerCase()} receipt` : asShopping ? "Add shopping receipt" : "Add grocery receipt"} description={manual ? "No photo? Type it in. Items you list still show up in the Price tracker. With only a total, it counts toward spending but not price comparison." : (asShopping ? "Scan the receipt, then check the items and pick how you paid." : "Scan the receipt, then check the items. Prices are tracked per item over time.")} />
      <SetupCard icon={Receipt} title="The receipt" help="Photo, items and how you paid" className="mt-4" bodyClassName="p-4 md:p-5">
          <OfflineNotice savedAt={savedAt} writable />
          <form onSubmit={submit} className="space-y-5">
            {!receiptId && manual && (
              <Button variant="ghost" type="button" onClick={() => setManual(false)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 min-h-11 text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="scan-instead">Scan a photo instead</Button>
            )}
            {(!manual || receiptId) && (
            <div className="space-y-2">
              <label className="text-sm font-medium">Receipt photo</label>
              <AiScanMeter />
              <ReceiptCapture
                incoming={incoming}
                onIncomingTaken={() => setIncoming(null)}
                preview={preview}
                busy={scanning}
                busyLabel="Reading items..."
                maxSide={2400}
                onFile={(f, url) => { setFile(f); setPreview(url); scan(f); }}
                onClear={() => { setFile(null); setPreview(null); setNote(null); }}
              />
              {note && <p className="rounded-lg bg-muted p-2 text-xs text-muted-foreground">{note}</p>}
              {currencyNote && (
                <div className={`flex items-start gap-2 rounded-xl p-3 text-sm ${currencyNote.tone === "warn" ? "bg-amber-50 text-amber-900" : currencyNote.tone === "good" ? "bg-green-50 text-green-900" : "bg-blue-50 text-blue-900"}`} data-testid="currency-note" role="status">
                  <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1">{currencyNote.text}</span>
                  {currencyNote.undo && <Button variant="ghost" type="button" className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto min-h-11 shrink-0 px-1 font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="currency-undo" onClick={() => { currencyChosen.current = true; setCurrency(currencyNote.undo as string); setCurrencyNote(null); }}>Undo</Button>}
                </div>
              )}
              {!receiptId && !preview && !scanning && (
                <Button variant="ghost" type="button" onClick={() => { setManual(true); setRows((rs) => (rs.length ? rs : [blankRow()])); }} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 min-h-11 text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="add-by-hand">Camera not working? Add by hand</Button>
              )}
            </div>
            )}

            {!receiptId && manual && (
              <div className="space-y-2" data-testid="manual-photo">
                <label className="text-sm font-medium">Photo of the receipt <span className="font-normal text-muted-foreground">(optional)</span></label>
                <ReceiptCapture preview={preview} busy={false} maxSide={2400} onFile={(f, url) => { setFile(f); setPreview(url); }} onClear={() => { setFile(null); setPreview(null); }} />
                <p className="text-xs text-muted-foreground">Worth keeping when the receipt only says &quot;1 ITEM&quot;. It is kept, not read.</p>
              </div>
            )}

            <div className="space-y-2" data-testid="whose-purchase">
              <span className="text-sm font-medium" id="whose">Whose purchase is this?</span>
              <div className="space-y-2" role="radiogroup" aria-labelledby="whose">
                {[{ on: false, title: "I paid for it", sub: "Counts toward your personal spending." }, { on: true, title: "Just keeping the prices", sub: "I did not pay for this, for example I bought it for someone. It is not counted in my spending." }].map((o) => (
                  <Button variant="ghost" key={o.title} type="button" role="radio" aria-checked={pricesOnly === o.on} onClick={() => setPricesOnly(o.on)} className={`h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto flex min-h-14 w-full items-start gap-3 rounded-xl border-2 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${pricesOnly === o.on ? "border-blue-600 bg-blue-50 dark:bg-blue-950" : "border-input"}`}>
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${pricesOnly === o.on ? "border-blue-600" : "border-muted-foreground"}`}>{pricesOnly === o.on && <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />}</span>
                    <span><b className="block text-[15px]">{o.title}</b><span className="text-[13px] text-muted-foreground">{o.sub}</span></span>
                  </Button>
                ))}
              </div>
              {pricesOnly && <p className="flex gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-[13px] text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100" data-testid="prices-only-note"><Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />The items still go to the Price tracker, so you can compare shops later. Nothing is added to your spending, budget or reports.</p>}
            </div>

            {!receiptId && !pricesOnly && <HouseholdMark value={household} onChange={setHousehold} />}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="col-span-2 min-w-0 space-y-2 sm:col-span-3">
                <label htmlFor="gr-store" className="text-sm font-medium">Store</label>
                <Input id="gr-store" value={store} onChange={(e) => setStore(e.target.value)} placeholder="Where did you shop?" maxLength={120} />
              </div>
              <div className="col-span-2 min-w-0 space-y-2 sm:col-span-1">
                <label htmlFor="gr-date" className="text-sm font-medium">Date</label>
                <Input id="gr-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="min-w-0 space-y-2">
                <label htmlFor="gr-currency" className="text-sm font-medium">Currency</label>
                <Select id="gr-currency" value={currency} onChange={(e) => { currencyChosen.current = true; setCurrency(e.target.value); }}>
                  {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </Select>
              </div>
              <div className="min-w-0 space-y-2">
                <label htmlFor="gr-total" className="text-sm font-medium">Receipt total</label>
                <Input id="gr-total" type="number" step="0.01" min="0" value={total} onChange={(e) => setTotal(e.target.value)} placeholder={itemsSum ? itemsSum.toFixed(2) : "0.00"} />
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="gr-area" className="text-sm font-medium">Shows up in</label>
              <Select id="gr-area" value={projectId ? `project:${projectId}` : typeId ? `type:${typeId}` : asShopping ? "shopping" : "groceries"} onChange={(e) => { const v = e.target.value; setNudge(null); setAutoNote(null); if (v.startsWith("project:")) { setProjectId(v.slice(8)); setTypeId(null); setAsShopping(false); } else if (v.startsWith("type:")) { setProjectId(null); setTypeId(v.slice(5)); setAsShopping(false); } else { setProjectId(null); setTypeId(null); setAsShopping(v === "shopping"); } }}>
                <option value="groceries">Groceries</option>
                <option value="shopping">Shopping</option>
                {types.map((t) => <option key={t.id} value={`type:${t.id}`}>{t.name}</option>)}
                {!receiptId && projects.length > 0 && <optgroup label="Projects">{projects.map((p) => <option key={p.id} value={`project:${p.id}`}>{p.name}</option>)}</optgroup>}
              </Select>
              {autoNote && !projectId && <p className="text-xs text-muted-foreground" data-testid="auto-filed">{autoNote}</p>}
              {projectId && <p className="text-xs text-muted-foreground" data-testid="project-note">Saved as one expense on this project, with the receipt photo. The item lines are not kept, and it counts under the project in your month.</p>}
            </div>
            <BoughtOnline site={onlineSite} arrives={arrivesOn} onSite={setOnlineSite} onArrives={setArrivesOn} />
            {!onlineSite && <BoughtIn value={boughtIn} detected={here.country} home={here.homeCountry} onChange={(c) => { countryChosen.current = true; setBoughtIn(c); }} />}
            <PaidWithPicker value={paidWith} onChange={(v) => { paidTouched.current = true; setPaidWith(v); }} />
            <TripPicker trips={trips} value={tripRef} suggested={suggestedTrip} onChange={(v) => { tripTouched.current = true; setTripRef(v); }} />

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium">Items ({rows.length})</label>
                <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => setRows((rs) => [...rs, { key: uid(), name: "", quantity: "1", unit_price: "", line_total: "", category: "Other", unit: "" }])}>
                  <Plus className="h-4 w-4" /> Add item
                </Button>
              </div>

              {rows.some((r) => r.flag || r.confirmed) && (
                <div className="space-y-3 rounded-2xl border bg-card p-4" data-testid="scan-summary">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700"><Eye className="h-5 w-5" /></span>
                    <div>
                      <p className="font-semibold">Read {rows.length} {rows.length === 1 ? "item" : "items"}</p>
                      <p className="text-xs text-muted-foreground">{witness ? "Two readers looked at the same photo" : "Checked against the receipt's own numbers"}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {rows.some((r) => r.confirmed) && <span className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-green-100 px-3 text-sm font-semibold text-green-800"><Check className="h-3.5 w-3.5" />{rows.filter((r) => r.confirmed).length} confirmed by both</span>}
                    {rows.some((r) => r.flag) && <span className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-amber-100 px-3 text-sm font-semibold text-amber-800"><AlertTriangle className="h-3.5 w-3.5" />{rows.filter((r) => r.flag).length} to check</span>}
                  </div>
                  {rows.some((r) => r.flag) && (
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-medium">
                      <input type="checkbox" className="h-5 w-5" checked={onlyCheck} onChange={(e) => setOnlyCheck(e.target.checked)} />
                      Show only items to check
                    </label>
                  )}
                </div>
              )}
              {secondLook > 0 && (
                <div className="flex gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900" data-testid="second-look">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                  <p><b>The AI took a second look.</b> The first reading did not add up to the receipt total, so it looked at the photo again. It read another price on {secondLook} {secondLook === 1 ? "row" : "rows"}: use it if it is right.</p>
                </div>
              )}

              {rows.length > 0 && !typed && (() => {
                const sp = splitReceipt(rows.map((r) => ({ category: r.category, line_total: money(r.line_total) })), shop, ownMap);
                // lines still in Other that the person has confirmed are groceries, not "needs a category"
                const confirmedOther = rows.filter((r) => r.category === "Other" && r.sorted).reduce((t, r) => t + money(r.line_total), 0);
                const needs = r2(sp.needs - confirmedOther), groceries = r2(sp.groceries + confirmedOther);
                const needCount = rows.filter((r) => needsCategory(r.category, r.sorted) && r.name.trim()).length;
                return (
                  <div className="space-y-2 rounded-2xl border bg-card p-3 text-sm" data-testid="receipt-split">
                    <b className="block text-[13px] tracking-wide text-muted-foreground">Where this receipt goes</b>
                    <div className="flex justify-between"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-green-600" />Groceries</span><b><Money amount={groceries} currency={currency} /></b></div>
                    {sp.own.map(([name, v]) => <div key={name} className="flex justify-between" data-testid="split-own"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: types.find((t) => t.name === name)?.color ?? "#475569" }} />{name}</span><b><Money amount={v} currency={currency} /></b></div>)}
                    {sp.shopping > 0 && <div className="flex justify-between" data-testid="split-shopping"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-fuchsia-600" />Shopping</span><b><Money amount={sp.shopping} currency={currency} /></b></div>}
                    {needs > 0 && <div className="flex justify-between text-amber-800 dark:text-amber-200" data-testid="split-needs"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />Needs a category</span><b><Money amount={needs} currency={currency} /></b></div>}
                    {needCount > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 dark:bg-amber-950 dark:text-amber-100">{needCount === 1 ? "1 line needs" : `${needCount} lines need`} a category. Until you pick one, {needCount === 1 ? "it counts" : "they count"} as Groceries.</p>}
                    <div className="flex items-center gap-3 border-t pt-1">
                      <span className="flex-1"><b className="block text-[14px]">Remember my choices</b><span className="text-xs text-muted-foreground">Next time, a product you sorted is sorted for you.</span></span>
                      <Switch label="Remember my choices" checked={remember} onChange={setRemember} />
                    </div>
                  </div>
                );
              })()}

              {rows.filter((r) => !onlyCheck || r.flag).map((r) => (
                <div key={r.key} className={`space-y-2 rounded-xl border p-3 ${r.flag ? "border-amber-300 border-l-4 border-l-amber-400 bg-amber-50/40" : !typed && needsCategory(r.category, r.sorted) && r.name.trim() ? "border-amber-300 bg-amber-50/40" : ""}`} data-flagged={r.flag ? "true" : undefined} data-needs-category={!typed && needsCategory(r.category, r.sorted) && r.name.trim() ? "true" : undefined}>
                  {r.flag && (
                    <div className="space-y-2" data-testid="row-check">
                      <div className="flex items-center gap-2"><span className="inline-flex min-h-[26px] items-center gap-1 rounded-full bg-amber-100 px-2.5 text-xs font-semibold text-amber-800"><AlertTriangle className="h-3.5 w-3.5" />Check</span></div>
                      <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">{r.flag}.</p>
                      <div className="flex flex-wrap gap-2">
                        {r.alt != null ? (
                          <>
                            <Button type="button" variant="outline" className="min-h-[44px] flex-1" onClick={() => settle(r.key)}>Keep {formatCurrency(money(r.line_total), currency)}</Button>
                            <Button type="button" variant="outline" className="min-h-[44px] flex-1" onClick={() => takeAlt(r)}>Use {formatCurrency(r.alt, currency)}</Button>
                          </>
                        ) : (
                          <Button type="button" variant="outline" className="min-h-[44px] w-full" onClick={() => settle(r.key)}>It is right</Button>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Input aria-label={`Item ${rows.findIndex((x) => x.key === r.key) + 1} name`} value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} onBlur={() => r.category === "Other" && !r.sorted && r.name && update(r.key, { category: sortLine(r.name, guessGroceryCategory(r.name)) })} placeholder={`Item name (blank saves as Item ${rows.findIndex((x) => x.key === r.key) + 1})`} maxLength={160} />
                    {r.confirmed && <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-800" title="Both readers agree" aria-label="Both readers agree"><Check className="h-4 w-4" /></span>}
                    <Button type="button" variant="ghost" size="icon" className="shrink-0 text-red-600" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label="Remove item">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  {!r.unit && !r.notWeighed && money(r.quantity) > 0 && !Number.isInteger(money(r.quantity)) && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 dark:border-amber-500/40 dark:bg-amber-500/10" data-testid="weigh-ask">
                      <p className="text-[13px] font-semibold text-amber-900 dark:text-amber-200">Sold by weight? Pick the unit</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button type="button" size="sm" className="min-h-[44px] rounded-full px-4" onClick={() => update(r.key, { unit: "kg" })}>kg</Button>
                        <Button type="button" size="sm" variant="outline" className="min-h-[44px] rounded-full px-4" onClick={() => update(r.key, { unit: "lb" })}>lb</Button>
                        <Button type="button" size="sm" variant="outline" className="min-h-[44px] rounded-full px-4" onClick={() => update(r.key, { notWeighed: true })}>Not by weight</Button>
                      </div>
                    </div>
                  )}
                  {r.unit && <p className="text-xs text-muted-foreground">Weighed: {money(r.quantity)} {r.unit} @ {formatCurrency(money(r.unit_price), currency)}/{r.unit}</p>}
                  <div className="grid grid-cols-3 gap-2">
                    <div><label htmlFor={`gr-${r.key}-qty`} className="text-xs text-muted-foreground">{r.unit ? `Weight (${r.unit})` : "Qty"}</label><Input id={`gr-${r.key}-qty`} type="number" step="any" min="0" value={r.quantity} onChange={(e) => setQty(r, e.target.value)} /></div>
                    <div><label htmlFor={`gr-${r.key}-price`} className="text-xs text-muted-foreground">{r.unit ? `Price per ${r.unit}` : "Price each"}</label><Input id={`gr-${r.key}-price`} type="number" step="0.01" min="0" value={r.unit_price} onChange={(e) => setUnit(r, e.target.value)} /></div>
                    <div><label htmlFor={`gr-${r.key}-line`} className="text-xs text-muted-foreground">Line total</label><Input id={`gr-${r.key}-line`} type="number" step="0.01" min="0" value={r.line_total} onChange={(e) => setLine(r, e.target.value)} /></div>
                  </div>
                  {!typed && <Select aria-label={`Item ${rows.findIndex((x) => x.key === r.key) + 1} category`} className="h-11 px-2 py-1" value={r.category} onChange={(e) => e.target.value === NEW_CATEGORY ? setNewFor(r.key) : update(r.key, { category: e.target.value, sorted: true })}>
                    {groupByMain([...categoryNames, ...ownNames].includes(r.category) ? [...categoryNames, ...ownNames] : [r.category, ...categoryNames, ...ownNames], [...groceryCategories, ...types.map((t) => ({ name: t.name, main: t.main ?? null }))]).map((g) => (
                      <optgroup key={g.main} label={g.main}>{g.names.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>
                    ))}
                    {!missing && <option value={NEW_CATEGORY}>+ New category…</option>}
                  </Select>}
                  {newFor === r.key && (
                    <div className="rounded-xl border bg-card p-3" data-testid="line-new-category">
                      <p className="mb-3 text-base font-bold">New category</p>
                      <NewTypeForm existing={types} onCancel={() => setNewFor(null)} onSaved={(_id, t) => { reloadTypes(); update(r.key, { category: t.name, sorted: true }); setNewFor(null); }} />
                    </div>
                  )}
                  {!typed && needsCategory(r.category, r.sorted) && r.name.trim() && (
                    <div className="space-y-1.5" data-testid="needs-category">
                      <p className="text-[13px] font-semibold text-amber-800 dark:text-amber-200">Needs a category</p>
                      <div className="flex flex-wrap gap-1.5">
                        {["Pantry", "Snacks", "Shopping", "Other"].filter((c) => categoryNames.includes(c)).map((c) => (
                          <Button variant="ghost" key={c} type="button" onClick={() => update(r.key, { category: c, sorted: true })} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto min-h-9 rounded-full border bg-background px-3 text-[13px] font-bold" data-testid={`pick-${c}`}>{c}</Button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {rows.length > 0 && (() => {
                const off = !!total && Math.abs(diff) > 0.05;
                return (
                  <div className={`flex items-start gap-3 rounded-2xl border p-3 text-sm ${off ? "border-amber-300 bg-amber-50 text-amber-900" : "border-green-200 bg-green-50 text-green-900"}`} data-testid="items-total">
                    <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${off ? "bg-amber-100" : "bg-green-100"}`}>{off ? <AlertTriangle className="h-4 w-4" /> : <Check className="h-4 w-4" />}</span>
                    <p>
                      <b>Items add up to {formatCurrency(itemsSum, currency)}</b>
                      <br />
                      {off
                        ? `${formatCurrency(Math.abs(diff), currency)} ${diff > 0 ? "less" : "more"} than the receipt total, ${formatCurrency(money(total), currency)}. That can be tax, bags or discounts, or a missed or misread item.`
                        : total ? `Same as the receipt total, ${formatCurrency(money(total), currency)}` : "Enter the receipt total above to compare."}
                    </p>
                  </div>
                );
              })()}
            </div>

            <div className="space-y-2">
              <label htmlFor="gr-notes" className="text-sm font-medium">Notes <span className="font-normal text-muted-foreground">(optional)</span></label>
              <Input id="gr-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>

            {error && <Alert>{error}</Alert>}
            <Button type="submit" disabled={saving || scanning} className="w-full">{saving ? "Saving..." : pricesOnly ? "Save prices" : "Save receipt"}</Button>
          </form>
      </SetupCard>
      {dollarAsk && (() => {
        const t = money(total);
        const was = dollarAsk.was;
        const pick = (code: string, text: string) => { currencyChosen.current = true; setCurrency(code); setDollarAsk(null); setCurrencyNote({ text, undo: code === dollarAsk.suggest ? was : null, tone: "good" }); };
        return (
          <div className="app-frame fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="dollar-title" data-testid="dollar-sheet">
            <div className="w-full max-w-md rounded-t-3xl bg-background p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-3xl">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><AlertTriangle className="h-5 w-5" aria-hidden="true" /></span>
                <div>
                  <h2 id="dollar-title" className="text-lg font-bold leading-tight">$ found on this receipt</h2>
                  <p className="mt-1.5 text-sm text-muted-foreground">The receipt only shows a <b>$</b> sign, no “USD”. You live in <b>{(homeRef.current || "").trim()}</b>, where shops price in florins, so this is most likely <b>{dollarAsk.suggest}</b>.</p>
                </div>
              </div>
              {t > 0 && (
                <dl className="mt-3 space-y-1 rounded-xl border bg-muted/40 p-3 text-sm">
                  <div className="flex justify-between gap-3"><dt>Total on the receipt</dt><dd className="font-semibold">{t.toFixed(2)}</dd></div>
                  <div className="flex justify-between gap-3"><dt>Switch to {dollarAsk.suggest}</dt><dd className="font-semibold text-green-700">{formatCurrency(t, dollarAsk.suggest)} · numbers stay the same</dd></div>
                  <div className="flex justify-between gap-3"><dt>Keep {was}</dt><dd className="font-semibold">{formatCurrency(t, was)}{was === "USD" ? ` ≈ ${formatCurrency(Math.round(t * AWG_PER_USD * 100) / 100, "AWG")}` : ""}</dd></div>
                </dl>
              )}
              <Button type="button" className="mt-4 min-h-12 w-full text-base" data-testid="dollar-switch" onClick={() => pick(dollarAsk.suggest, `Currency set to ${dollarAsk.suggest} because the receipt only showed $ and you live in ${(homeRef.current || "").trim()}. Amounts were not changed.`)}>Switch to {dollarAsk.suggest}</Button>
              <Button type="button" variant="outline" className="mt-2 min-h-12 w-full" data-testid="dollar-keep" onClick={() => pick(was, `Kept as ${was}.${store.trim() ? ` ${store.trim()} will use it next time you save.` : ""}`)}>{was === "USD" ? "Keep USD, it is a dollar receipt" : `Keep ${was}`}</Button>
              <p className="mt-2 text-center text-xs text-muted-foreground">You can change it any time in Currency.</p>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

