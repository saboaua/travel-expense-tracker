"use client";

import { TileButton } from "@/components/ui/TileButton";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { SetupCard } from "@/components/ui/setup-card";
import { Tabs } from "@/components/ui/tabs";
import { ToggleChip } from "@/components/ui/chip";
import { Coins } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Money } from "@/components/ui/money";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useConfirm } from "@/components/ui/confirm";
import { resolveType } from "@/lib/personal/project-types";
import { PERSONAL_SPEND_COLS, PERSONAL_SPEND_COLS_BASE, PERSONAL_SPEND_COLS_MID, withColumnFallback, withColumnFallback3 } from "@/lib/columns";
import { useHouseAreas, useQuickCategories } from "@/lib/use-categories";
import { mainOf, pickerGroups } from "@/lib/personal/main-categories";
import { ReceiptCapture } from "@/components/personal/ReceiptCapture";
import { toUsd } from "@/lib/currencies";
import { useCurrencies } from "@/lib/use-currencies";
import { AmountField } from "@/components/personal/AmountField";
import { useUsdRate } from "@/lib/personal/use-rate";
import { AREA_PREFIX, houseTarget, parseAmount, quickCategoryList, QUICK_CATEGORIES, QUICK_DEFAULT_CURRENCY, recentNames, topCategories, groupByCategory, quickSpends, summarizeSpends, type SpendRow } from "@/lib/personal/quick-spend";
import { openSigned } from "@/lib/open-signed";
import { fetchAll } from "@/lib/personal/fetch-all";
import { monthLabel, shiftMonth } from "@/lib/personal/utilities";
import { addDaysISO, formatCurrency, formatDate, todayISO } from "@/lib/utils";
import { browserOutbox } from "@/lib/outbox";
import { browserBlobs } from "@/lib/offline-store";
import { deleteRow, isRowSave, makeRowApi, saveRow } from "@/lib/row-outbox";
import { DestinationTiles, QuickFuel, QuickGroceries, QuickOther, QuickShopping, QuickUtilities } from "@/components/personal/QuickDestinations";
import { DEST_KEY, isDest, type Dest } from "@/lib/personal/quick-targets";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

type Listed = SpendRow & { waiting?: boolean };

/** Personal purchases with no receipt. Never touches business trips, which still need a receipt or invoice. */
export function QuickSpend() {
  const currencies = useCurrencies();
  const confirm = useConfirm();
  const [dest, setDest] = useState<Dest>("everyday");
  // The tile you used last comes back next time
  useEffect(() => { try { const v = localStorage.getItem(DEST_KEY); if (isDest(v)) setDest(v); } catch { /* private mode */ } }, []);
  const pickDest = (d: Dest) => { setDest(d); try { localStorage.setItem(DEST_KEY, d); } catch { /* private mode */ } };
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(QUICK_DEFAULT_CURRENCY);
  const [what, setWhat] = useState("");
  const [category, setCategory] = useState<string>(QUICK_CATEGORIES[0]);
  const [date, setDate] = useState(todayISO());
  const [pickDate, setPickDate] = useState(false);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [rows, setRows] = useState<Listed[] | null>(null);
  // Looking back: the month shown in the list, and any one spend opened to change or delete
  const [viewMonth, setViewMonth] = useState(todayISO().slice(0, 7));
  const [older, setOlder] = useState<Listed[] | null>(null);
  const [editing, setEditing] = useState<Listed | null>(null);
  const [photoGone, setPhotoGone] = useState(false);
  const [rateTouched, setRateTouched] = useState(false);
  const { rate, setRate } = useUsdRate(currency);
  // House extras: an optional project and a photo of the invoice
  const [projectId, setProjectId] = useState("");
  const [projects, setProjects] = useState<{ id: string; name: string; project_type?: string | null; type_label?: string | null }[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const isHouse = category === "House";
  const areas = useHouseAreas();
  const adminCategories = useQuickCategories();
  // the admin's list; a spend being changed keeps its own category on the page even if it was removed since
  const categories = useMemo(() => quickCategoryList(adminCategories.map((c) => c.name), editing?.category), [adminCategories, editing?.category]);
  useEffect(() => {
    const sb = createClient();
    const list = (cols: string) => sb.from("personal_projects").select(cols).eq("kind", "home_project").eq("status", "active").order("created_at", { ascending: false }).limit(50);
    // The type is shown next to the name; a database without the types migration just shows the name
    withColumnFallback(list, "id, name, project_type, type_label", "id, name")
      .then(({ data }) => setProjects(((data ?? []) as unknown) as { id: string; name: string; project_type?: string | null; type_label?: string | null }[]));
  }, []);

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    const uid = session?.user.id;
    if (!uid) return;
    const since = addDaysISO(todayISO(), -60);
    const { data, error: e } = await withColumnFallback3((cols) => supabase.from("personal_spends").select(cols).gte("expense_date", since).order("expense_date", { ascending: false }).order("created_at", { ascending: false }).limit(300), PERSONAL_SPEND_COLS, PERSONAL_SPEND_COLS_MID, PERSONAL_SPEND_COLS_BASE);
    const waiting = (await browserOutbox.list().catch(() => []))
      .filter((i) => isRowSave(i) && i.table === "personal_spends" && i.isNew)
      .map((i) => ({ id: i.id, ...(isRowSave(i) ? i.row : {}), waiting: true }) as unknown as Listed);
    if (e && !waiting.length) { setRows(/relation|schema cache/i.test(e.message) ? [] : null); if (/relation|schema cache/i.test(e.message)) setError("Run supabase/migration_quick_spend.sql in Supabase first."); return; }
    setRows([...waiting, ...((data ?? []) as unknown as Listed[])]);
  }, []);
  useEffect(() => { load(); }, [load]);
  // An earlier month is loaded on its own, so any spend can be found, not just the last two months
  const loadOlder = useCallback(async (m: string) => {
    const supabase = createClient();
    const from = `${m}-01`, to = `${shiftMonth(from, 1)}`;
    try {
      const data = await fetchAll<Listed>((a, b) => withColumnFallback3((cols) => supabase.from("personal_spends").select(cols).gte("expense_date", from).lt("expense_date", to).order("expense_date", { ascending: false }).order("id").range(a, b), PERSONAL_SPEND_COLS, PERSONAL_SPEND_COLS_MID, PERSONAL_SPEND_COLS_BASE) as unknown as PromiseLike<{ data: Listed[] | null; error: { message: string } | null }>);
      setOlder(data);
    } catch { setOlder(null); setError("Could not load that month. Check your connection."); }
  }, []);
  const currentMonth = todayISO().slice(0, 7);
  useEffect(() => { if (viewMonth === currentMonth) setOlder(null); else loadOlder(viewMonth); }, [viewMonth, currentMonth, loadOlder]);

  const names = useMemo(() => recentNames(rows ?? []), [rows]);
  // the categories you use most, as one-tap buttons above the full Main -> sub list (only the ones still on the page)
  const usual = useMemo(() => topCategories(rows ?? []).filter((c) => categories.includes(c)), [rows, categories]);
  const month = todayISO().slice(0, 7);
  const thisMonth = useMemo(() => (rows ?? []).filter((r) => r.expense_date.startsWith(month)), [rows, month]);
  const shown = viewMonth === month ? thisMonth : older;
  const monthTotal = summarizeSpends(quickSpends(shown));
  const houseInMonth = summarizeSpends((shown ?? []).filter((r) => !quickSpends([r]).length));
  // The month list: grouped by category (default) or every spend in date order; the choice is remembered
  const [byCategory, setByCategory] = useState(true);
  const [open, setOpen] = useState<string[]>([]);
  useEffect(() => { try { if (localStorage.getItem("qs-view") === "list") setByCategory(false); } catch { /* private mode */ } }, []);
  const pickView = (g: boolean) => { setByCategory(g); try { localStorage.setItem("qs-view", g ? "group" : "list"); } catch { /* private mode */ } };
  const groups = useMemo(() => groupByCategory(quickSpends(shown), monthTotal ? (monthTotal.currency as "AWG" | "USD") : undefined), [shown, monthTotal]);
  const choices = currencies.some((c) => c.code === "USD") && currencies.some((c) => c.code === QUICK_DEFAULT_CURRENCY) ? [QUICK_DEFAULT_CURRENCY, "USD"] : [];
  const others = currencies.filter((c) => !choices.includes(c.code));

  // the chosen category must be one on the page: when the list changes (or loads), a missing one falls back to the first
  useEffect(() => { if (!editing && !categories.includes(category)) setCategory(categories[0]); }, [categories, category, editing]);
  // Main -> sub: the main buttons first, then the choices under the one picked
  const groups2 = useMemo(() => pickerGroups(categories.map((n) => ({ name: n, main: adminCategories.find((a) => a.name === n)?.main ?? null })), category), [categories, adminCategories, category]);
  const mainPicked = mainOf(category, adminCategories);
  const pick = (label: string, on: boolean, onClick: () => void, testId?: string) => <ToggleChip key={label} onClick={onClick} on={on} data-testid={testId}>{label}</ToggleChip>;
  const subsPicked = groups2.find((g) => g.main === mainPicked)?.subs ?? [];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setDone(null);
    const amt = parseAmount(amount);
    if (amt == null) return setError("Enter the amount you spent.");
    const rateNum = currency === "USD" ? 1 : Number(rate);
    if (!(rateNum > 0)) return setError("Enter an exchange rate to USD.");
    setSaving(true);
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user.id;
      if (!uid) throw new Error("Sign in again to save.");
      // Only sent when chosen, so a database without the House migrations still saves everything else
      const house = isHouse ? houseTarget(projectId) : {};
      // Changing a spend keeps the rate it was entered with unless you type another; the house columns are only cleared if it had them
      const keepRate = editing && editing.currency === currency && !rateTouched && Number(editing.exchange_rate) > 0 ? Number(editing.exchange_rate) : null;
      const rateUsed = currency === "USD" ? 1 : keepRate ?? rateNum;
      const cleared = editing && (editing.project_id || editing.house_area) ? { project_id: null, house_area: null } : {};
      const removePhoto = !!editing && !!editing.receipt_path && photoGone && !file;
      const row = { merchant: what.trim() || null, amount: amt, currency, exchange_rate: rateUsed, amount_usd: toUsd(amt, rateUsed), category, expense_date: date, notes: notes.trim() || null, ...cleared, ...house, ...(removePhoto ? { receipt_path: null } : {}) };
      const withPhoto = isHouse ? file : null;
      const waiting = editing ? (await browserOutbox.list().catch(() => [])).find((i) => i.id === editing.id) ?? null : null;
      const r = await saveRow({
        api: makeRowApi(supabase), store: browserOutbox, userId: uid, table: "personal_spends", row, id: editing?.id, waiting,
        file: withPhoto, fileColumn: withPhoto ? "receipt_path" : undefined, bucket: withPhoto ? "receipts" : undefined, folder: "personal/spends", currentPath: editing?.receipt_path ?? null,
        keep: (path, blob) => browserBlobs.put(`receipts/${path}`, blob),
        label: row.merchant || category, summary: editing ? "Quick spend · change" : "Quick spend · new",
      });
      // A photo you removed is deleted from storage too, so nothing is left behind
      if (removePhoto && editing?.receipt_path) await supabase.storage.from("receipts").remove([editing.receipt_path]).catch(() => {});
      setDone(`${r.queued ? "Saved on this phone, will send when you are online" : editing ? "Changed" : "Saved"}: ${formatCurrency(amt, currency)}${row.merchant ? ` · ${row.merchant}` : ""}`);
      clearForm();
      await load();
      if (viewMonth !== month) await loadOlder(viewMonth);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const clearForm = () => {
    setEditing(null); setPhotoGone(false); setRateTouched(false);
    setAmount(""); setWhat(""); setNotes(""); setDate(todayISO()); setPickDate(false); setProjectId(""); setFile(null); setPreview(null);
  };
  /** Opens one spend, from any month, in the form above to change it */
  const startEdit = (r: Listed) => {
    setError(null); setDone(null);
    setEditing(r); setPhotoGone(false); setRateTouched(false); setFile(null); setPreview(null);
    setAmount(String(r.amount)); setCurrency(r.currency); setWhat(r.merchant ?? ""); setCategory(r.category);
    setDate(r.expense_date); setPickDate(r.expense_date !== todayISO() && r.expense_date !== addDaysISO(todayISO(), -1));
    setNotes((r as unknown as { notes?: string | null }).notes ?? "");
    setProjectId(r.project_id ?? (r.house_area ? `${AREA_PREFIX}${r.house_area}` : ""));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const remove = async (r: Listed) => {
    if (!(await confirm({ title: "Delete this spend?", message: `${r.merchant || r.category}, ${formatCurrency(Number(r.amount), r.currency)}`, destructive: true }))) return;
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in again to delete.");
      await deleteRow({
        api: makeRowApi(supabase), store: browserOutbox, userId: session.user.id, table: "personal_spends", id: r.id, paths: r.receipt_path ? [r.receipt_path] : [],
        waiting: (await browserOutbox.list().catch(() => [])).find((i) => i.id === r.id) ?? null, label: r.merchant || r.category, summary: "Quick spend · delete",
      });
      if (editing?.id === r.id) clearForm();
      await load();
      if (viewMonth !== month) await loadOlder(viewMonth);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
    }
  };

  const renderRow = (r: Listed) => (
    <li key={r.id} className="flex min-h-14 items-center gap-3 py-2" data-testid="spend-row">
      <Button variant="ghost" type="button" onClick={() => startEdit(r)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="spend-open" aria-label={`Change ${r.merchant || r.category}`}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold">{r.merchant || r.category}</span>
        <span className="block text-[13px] text-muted-foreground">{formatDate(r.expense_date)} · {r.category}{r.waiting ? " · waiting to send" : ""}</span>
      </span>
      <span className="text-[15px] font-bold tabular-nums"><Money amount={Number(r.amount)} currency={r.currency} /></span>
      </Button>
      <Button variant="ghost" type="button" onClick={() => remove(r)} aria-label={`Delete ${r.merchant || r.category}`} className="justify-start whitespace-normal font-normal p-0 flex h-11 w-11 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:hover:bg-red-950"><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
    </li>
  );

  const yesterday = addDaysISO(todayISO(), -1);
  const label = "mb-1.5 block text-[13px] font-bold text-foreground/80";
  return (
    <div className={`${PAGE_WIDTH.wide} p-4 pb-28 md:p-8 lg:grid lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)] lg:gap-x-8`}>
      <div className="lg:col-span-2">
      <BackLink href="/personal">Personal</BackLink>
      <PageHeader plain icon={!editing ? <TileButton id="spend" icon={Coins} tone="spend" /> : undefined} title={editing ? "Change spend" : "Quick spend"} description="For purchases with no receipt. It counts toward your personal spending and never goes to a business trip, which still needs a receipt or invoice." />

      {!editing && <div className="mt-4"><DestinationTiles value={dest} onChange={pickDest} /></div>}
      </div>
      {dest === "everyday" || editing ? (
      <>
      <form onSubmit={submit} className="mt-4 self-start lg:col-start-1 lg:row-start-2" data-testid="quick-spend-form">
      <SetupCard icon={Coins} title={editing ? "The spend" : "New spend"} help="Amount, what it was and when">
        <div>
          <label htmlFor="qs-amount" className={label}>Amount</label>
          <AmountField id="qs-amount" amount={amount} onAmount={setAmount} currency={currency} onCurrency={setCurrency} choices={choices} others={others} rate={rate} onRate={(v) => { setRateTouched(true); setRate(v); }} />
        </div>

        <div>
          <label htmlFor="qs-what" className={label}>What was it?</label>
          <Input id="qs-what" value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Coffee, peanuts, bus fare" maxLength={120} className="h-12 text-base" />
          {names.length > 0 && (
            <div className="mt-2" data-testid="recent-names">
              <div className="flex flex-wrap gap-2">
                {names.map((n) => (
                  <Button variant="ghost" key={n.name} type="button" onClick={() => { setWhat(n.name); setCategory(n.category); if (!amount) { setAmount(n.amount ? String(n.amount) : ""); setCurrency(n.currency); } }} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto inline-flex min-h-11 items-center rounded-full bg-blue-50 px-3 text-sm font-semibold text-blue-800 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-blue-950 dark:text-blue-200">{n.name}</Button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">Your recent ones. Tap to fill in the name, category and last amount.</p>
            </div>
          )}
        </div>

        <div>
          <span className={label} id="qs-cat">Category</span>
          {usual.length >= 2 && (
            <div className="mb-2 flex flex-wrap gap-2" role="group" aria-label="Your usual categories" data-testid="qs-usual">
              {usual.map((c) => pick(c, category === c, () => setCategory(c), "qs-usual-pick"))}
            </div>
          )}
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="qs-cat">
            {groups2.map((g) => pick(g.main, mainPicked === g.main, () => { if (mainPicked !== g.main) setCategory(g.subs[0]); }, "qs-main"))}
          </div>
          {subsPicked.length > 0 && !(subsPicked.length === 1 && subsPicked[0] === mainPicked) && (
            <div className="mt-2 flex flex-wrap gap-2 border-l-2 border-primary/30 pl-3" role="group" aria-label={`${mainPicked} categories`} data-testid="qs-subs">
              {subsPicked.map((c) => pick(c, category === c, () => setCategory(c)))}
            </div>
          )}
        </div>

        {isHouse && (
          <div className="space-y-3 border-t pt-3" data-testid="house-extras">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">For the house</p>
            <div>
              <label htmlFor="qs-project" className={label}>Part of a project or an area <span className="font-normal text-muted-foreground">(optional)</span></label>
              <Select id="qs-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">None: just a repair</option>
                {projects.length > 0 && <optgroup label="Your projects">{projects.map((p) => <option key={p.id} value={p.id}>{p.project_type && p.project_type !== "home" ? `${p.name} (${resolveType(p).label})` : p.name}</option>)}</optgroup>}
                {areas.length > 0 && <optgroup label="Areas of the house">{areas.map((a) => <option key={a.name} value={`${AREA_PREFIX}${a.name}`}>{a.name}</option>)}</optgroup>}
              </Select>
            </div>
            <div>
              <span className={label}>Photo of the invoice <span className="font-normal text-muted-foreground">(optional, good for warranty and returns)</span></span>
              {editing?.receipt_path && !photoGone && !file ? (
                <div className="flex items-center gap-3 rounded-xl border bg-muted/40 px-3 py-2" data-testid="spend-photo-saved">
                  <span className="min-w-0 flex-1 text-sm font-semibold">Photo saved</span>
                  <Button variant="ghost" type="button" onClick={() => openSigned(async () => (await createClient().storage.from("receipts").createSignedUrl(editing.receipt_path!, 3600)).data?.signedUrl)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto min-h-11 px-2 text-sm font-semibold text-primary">View</Button>
                  <Button variant="ghost" type="button" onClick={() => setPhotoGone(true)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto min-h-11 px-2 text-sm font-semibold text-red-600" data-testid="spend-photo-remove">Remove</Button>
                </div>
              ) : (
                <ReceiptCapture preview={preview} busy={false} maxSide={1600} onFile={(f, url) => { setFile(f); setPreview(url); }} onClear={() => { setFile(null); setPreview(null); }} />
              )}
            </div>
          </div>
        )}

        <div>
          <span className={label} id="qs-date">Date</span>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="qs-date">
            <ToggleChip onClick={() => { setPickDate(false); setDate(todayISO()); }} on={!pickDate && date === todayISO()}>Today</ToggleChip>
            <ToggleChip onClick={() => { setPickDate(false); setDate(yesterday); }} on={!pickDate && date === yesterday}>Yesterday</ToggleChip>
            <ToggleChip onClick={() => setPickDate(true)} on={pickDate}>Pick a date</ToggleChip>
          </div>
          {pickDate && <Input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className="mt-2 h-12" aria-label="Date" />}
        </div>

        <div>
          <label htmlFor="qs-note" className={label}>Note <span className="font-normal text-muted-foreground">(optional)</span></label>
          <Input id="qs-note" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Add a note" maxLength={500} />
        </div>

        {error && <Alert>{error}</Alert>}
        {done && <Alert variant="success" data-testid="quick-spend-done">{done}</Alert>}
        <Button type="submit" disabled={saving} className="h-12 w-full text-base" data-testid="quick-spend-save">{saving ? "Saving..." : editing ? "Save changes" : "Save spend"}</Button>
        {editing && (
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-12 flex-1" onClick={clearForm} data-testid="spend-edit-cancel">Cancel</Button>
            <Button variant="ghost" type="button" onClick={() => remove(editing)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-md text-sm font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950" data-testid="spend-edit-delete"><Trash2 className="h-4 w-4" aria-hidden="true" /> Delete this spend</Button>
          </div>
        )}
      </SetupCard>
      </form>

      <div className="lg:col-start-2 lg:row-start-2 lg:min-w-0">
      <Link href="/personal/house" className="mt-6 inline-flex lg:mt-4 min-h-11 items-center gap-1 text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="house-link">House &amp; repairs</Link>
      <div className="mt-4 flex items-center gap-1" data-testid="month-stepper">
        <Button variant="ghost" type="button" onClick={() => setViewMonth(shiftMonth(`${viewMonth}-01`, -1).slice(0, 7))} aria-label="Earlier month" className="justify-start whitespace-normal font-normal p-0 flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
        <h2 className="flex-1 text-center text-[17px] font-bold" data-testid="month-label">{viewMonth === month ? "This month" : monthLabel(`${viewMonth}-01`)}</h2>
        <Button variant="ghost" type="button" onClick={() => setViewMonth(shiftMonth(`${viewMonth}-01`, 1).slice(0, 7))} disabled={viewMonth >= month} aria-label="Later month" className="justify-start whitespace-normal font-normal p-0 flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent disabled:opacity-30"><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
      </div>
      {monthTotal && <p className="mt-1 text-[26px] font-bold tabular-nums tracking-tight" data-testid="month-total"><Money amount={monthTotal.total} currency={monthTotal.currency} /> <span className="text-sm font-medium text-muted-foreground">in {monthTotal.count} {monthTotal.count === 1 ? "spend" : "spends"}</span></p>}
      {houseInMonth && <p className="mt-1 text-xs text-muted-foreground" data-testid="month-house-note">Not included: {formatCurrency(houseInMonth.total, houseInMonth.currency)} of house costs, counted under House &amp; repairs.</p>}
      <SetupCard icon={Coins} title={viewMonth === month ? "This month's spends" : "Spends"} className="mt-3" bodyClassName="px-4 py-0" data-testid="spend-list">
        {rows === null || shown === null ? <p className="py-4 text-sm text-muted-foreground">&nbsp;</p> : shown.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">{viewMonth === month ? "Nothing yet this month." : "Nothing in this month."}</p>
        ) : (
          <>
            <div className="py-3" data-testid="spend-view">
              <Tabs semantics="group" fullWidth label="How to show this month" testIdPrefix="spend-view" value={byCategory ? "category" : "list"} onChange={(v) => pickView(v === "category")} options={[{ id: "category", label: "By category" }, { id: "list", label: "All spends" }]} />
            </div>
            {byCategory && groups.length > 0 ? (
              <ul className="divide-y border-t" data-testid="spend-groups">
                {groups.map((g) => {
                  const isOpen = open.includes(g.category);
                  return (
                    <li key={g.category} data-testid="spend-group" data-category={g.category}>
                      <Button variant="ghost" type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? open.filter((c) => c !== g.category) : [...open, g.category])} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto block w-full py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                        <span className="flex items-baseline gap-2">
                          <span className="flex min-w-0 flex-1 items-center gap-1 text-[15px] font-semibold"><span className="truncate">{g.category}</span><ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? "" : "-rotate-90"}`} aria-hidden="true" /></span>
                          <span className="text-[15px] font-bold tabular-nums" data-testid="spend-group-total"><Money amount={g.total} currency={monthTotal?.currency ?? "AWG"} /></span>
                        </span>
                        <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(g.share, 2)}%` }} /></span>
                        <span className="mt-1 block text-xs text-muted-foreground">{g.count} {g.count === 1 ? "spend" : "spends"} · {g.share}%{g.count > 1 ? ` · about ${formatCurrency(Math.round(g.total / g.count), monthTotal?.currency ?? "AWG")} each` : ""}</span>
                      </Button>
                      {isOpen && <ul className="mb-3 divide-y rounded-xl bg-muted/40 px-3" data-testid="spend-group-rows">{g.rows.map(renderRow)}</ul>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <ul className="divide-y border-t">{shown.map(renderRow)}</ul>
            )}
          </>
        )}
      </SetupCard>
      </div>
      </>
      ) : (
        <div className="mt-4 lg:col-start-1" data-testid="quick-panel">{dest === "groceries" ? <QuickGroceries /> : dest === "shopping" ? <QuickShopping /> : dest === "other" ? <QuickOther /> : dest === "fuel" ? <QuickFuel /> : <QuickUtilities />}</div>
      )}
    </div>
  );
}
