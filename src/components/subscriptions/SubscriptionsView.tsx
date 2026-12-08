"use client";

import { TileButton } from "@/components/ui/TileButton";
import { Repeat } from "lucide-react";
import { createPortal } from "react-dom";
import { Money } from "@/components/ui/money";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bell, CalendarPlus, ExternalLink, ListChecks, Plus, TrendingUp, Upload, X, Clock } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { SUBSCRIPTION_COLS, SUBSCRIPTION_COLS_LOGO, SUBSCRIPTION_COLS_PAY, isMissingColumn } from "@/lib/columns";
import { PaidWithPicker } from "@/components/personal/PaidWithPicker";
import { paidLabel, type PaidWith } from "@/lib/paid-with";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { HeaderAction, HeaderChip, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { SubLogo } from "@/components/logos/SubLogo";
import { SubLogoChoice } from "@/components/logos/SubLogoChoice";
import { cleanDomain, type LibraryLogo } from "@/lib/logo-match";
import { RenewalBar } from "@/components/subscriptions/RenewalBar";
import { useConfirm } from "@/components/ui/confirm";
import { cn, formatCurrency, formatDate, todayISO } from "@/lib/utils";
import { CURRENCIES } from "@/lib/currencies";
import {
  CYCLES, alerts, approxUsd, buildIcs, cycleLabel, daysUntil, importCsv, myShare, nextDue, subPaid, totalsByCurrency, upcoming, validateSub, withPrice,
  type Sub, type SubInput,
} from "@/lib/subscriptions";
import { Select } from "@/components/ui/select";
import { ToggleChip } from "@/components/ui/chip";
import { Tabs } from "@/components/ui/tabs";

const FILTERS = ["All", "Yearly", "Paused"] as const;
const blank = (today: string): SubInput => ({ name: "", price: "", currency: "USD", cycle: "monthly", next_payment: today, category: "", trial_ends: "", split_count: "1", remind_days: "3", cancel_url: "", notes: "" });

const field = "flex flex-col gap-1.5 text-sm font-medium";

function whenText(days: number) {
  return days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
}

export function SubscriptionsView() {
  const supabase = useMemo(() => createClient(), []);
  const confirm = useConfirm();
  const today = useMemo(() => todayISO(), []);
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<string>("All");
  const [category, setCategory] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; form: SubInput } | null>(null);
  const [paid, setPaid] = useState<PaidWith>("credit");
  const [hasPaid, setHasPaid] = useState(true);
  const [hasLogo, setHasLogo] = useState(true);
  const [library, setLibrary] = useState<LibraryLogo[]>([]);
  const [logo, setLogo] = useState<string | null>(null);
  const [website, setWebsite] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    let r = await supabase.from("subscriptions").select(SUBSCRIPTION_COLS_LOGO).order("name");
    // Until migration_logo_library.sql has run, subscriptions load without logos
    if (r.error && isMissingColumn(r.error)) { setHasLogo(false); r = (await supabase.from("subscriptions").select(SUBSCRIPTION_COLS_PAY).order("name")) as unknown as typeof r; }
    // Until migration_subscription_paid_with.sql has run, subscriptions load without how they are paid
    if (r.error && isMissingColumn(r.error)) { setHasPaid(false); r = (await supabase.from("subscriptions").select(SUBSCRIPTION_COLS).order("name")) as unknown as typeof r; }
    const { data, error: e } = r as unknown as { data: Record<string, unknown>[] | null; error: { message: string } | null };
    if (e) return setError(/does not exist|schema cache/i.test(e.message) ? "Subscriptions are not set up yet. Ask your administrator to run the latest database update." : "Could not load your subscriptions. Try again.");
    setError("");
    setSubs((data ?? []).map((r) => ({ ...r, price: Number(r.price), price_history: Array.isArray(r.price_history) ? r.price_history : [] })) as Sub[]);
  }, [supabase]);
  useEffect(() => { void load(); }, [load]);
  // The admin's logo library (empty until migration_logo_library.sql has run)
  useEffect(() => {
    void supabase.from("logo_library").select("id, name, keywords, logo").order("name").then(({ data }) => setLibrary((data ?? []) as LibraryLogo[]));
  }, [supabase]);

  const active = useMemo(() => (subs ?? []).filter((s) => s.status === "active"), [subs]);
  const totals = useMemo(() => totalsByCurrency(subs ?? [], today), [subs, today]);
  const usd = approxUsd(totals);
  const monthly = usd ?? totals[0]?.monthly ?? 0;
  const headCurrency = usd != null ? "USD" : totals[0]?.currency ?? "USD";
  const looks = useMemo(() => alerts(subs ?? [], today), [subs, today]);
  const soon = useMemo(() => upcoming(subs ?? [], today, 30).slice(0, 8), [subs, today]);
  const categories = useMemo(() => [...new Set((subs ?? []).map((s) => s.category).filter((c): c is string => !!c))].sort(), [subs]);
  const shown = useMemo(() => (subs ?? []).filter((s) => {
    if (filter === "Yearly" && s.cycle !== "yearly") return false;
    if (filter === "Paused" && s.status === "active") return false;
    if (filter !== "Paused" && s.status === "cancelled") return false;
    return !category || s.category === category;
  }), [subs, filter, category]);

  const open = (s?: Sub) => {
    setFormError("");
    setLogo(s?.logo ?? null);
    setWebsite(s?.website ?? "");
    setPaid(s ? subPaid(s) : "credit");
    setEditing(s ? { id: s.id, form: { name: s.name, price: String(s.price), currency: s.currency, cycle: s.cycle, next_payment: s.next_payment, category: s.category ?? "", trial_ends: s.trial_ends ?? "", split_count: String(s.split_count), remind_days: String(s.remind_days), cancel_url: s.cancel_url ?? "", notes: s.notes ?? "" } } : { id: null, form: blank(today) });
  };

  const save = async () => {
    if (!editing) return;
    const v = validateSub(editing.form);
    if (!v.ok) return setFormError(v.error);
    setSaving(true);
    const existing = subs?.find((s) => s.id === editing.id);
    const history = withPrice(existing?.price_history ?? [], v.value.price, today);
    const base = { ...v.value, price_history: history, reminded_for: null };
    const uid = editing.id ? null : (await supabase.auth.getUser()).data.user?.id;
    const write = (row: Record<string, unknown>) => (editing.id ? supabase.from("subscriptions").update(row).eq("id", editing.id) : supabase.from("subscriptions").insert({ ...row, status: "active", user_id: uid }));
    const withPay = hasPaid ? { ...base, paid_with: paid } : base;
    let { error: e } = await write(hasLogo ? { ...withPay, logo, website: cleanDomain(website) } : withPay);
    if (e && hasLogo && isMissingColumn(e)) { setHasLogo(false); ({ error: e } = await write(withPay)); }
    if (e && hasPaid && isMissingColumn(e)) { setHasPaid(false); ({ error: e } = await write(base)); }
    setSaving(false);
    if (e) return setFormError("Could not save. Check your connection and try again.");
    setEditing(null);
    await load();
  };

  const setStatus = async (s: Sub, status: Sub["status"]) => {
    await supabase.from("subscriptions").update({ status }).eq("id", s.id);
    await load();
  };
  const remove = async (s: Sub) => {
    if (!(await confirm({ title: `Delete ${s.name}?`, message: "This removes it and its price history.", confirmLabel: "Delete", destructive: true }))) return;
    await supabase.from("subscriptions").delete().eq("id", s.id);
    setEditing(null);
    await load();
  };

  const download = () => {
    const blob = new Blob([buildIcs(subs ?? [], today)], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "subscriptions.ics";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const onCsv = async (file: File | undefined) => {
    if (!file) return;
    const r = importCsv(await file.text(), today);
    if (!r.rows.length) return setNote(r.errors[0] ?? "Nothing to import.");
    const uid = (await supabase.auth.getUser()).data.user?.id;
    const { error: e } = await supabase.from("subscriptions").insert(r.rows.map((x) => ({ ...x, status: "active", user_id: uid, price_history: withPrice([], x.price, today) })));
    setNote(e ? "Could not import the file." : `Imported ${r.rows.length} subscription${r.rows.length === 1 ? "" : "s"}.${r.errors.length ? ` ${r.errors.length} row${r.errors.length === 1 ? "" : "s"} skipped.` : ""}`);
    if (fileRef.current) fileRef.current.value = "";
    await load();
  };

  const form = editing?.form;
  const set = (k: keyof SubInput, v: string) => setEditing((c) => (c ? { ...c, form: { ...c.form, [k]: v } } : c));
  const editingSub = subs?.find((s) => s.id === editing?.id);

  return (
    <>
      <PageHeader plain icon={<TileButton id="subscriptions" icon={Repeat} tone="subscriptions" />} title="Subscriptions" description="Only you see these. No bank login needed."
        actions={<>{subs && <StatusChip soft>{active.length} active</StatusChip>}<Button onClick={() => open()} className="shrink-0"><Plus className="h-4 w-4" /> Add subscription</Button></>} />

      {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">{error}</p>}
      {note && <p role="status" className="rounded-lg border bg-muted/50 p-3 text-sm">{note}</p>}
      {!subs && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

      {subs && (
        <>
          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <p className="text-[13px] font-bold text-muted-foreground">You spend per month</p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-4xl font-bold tracking-tight"><Money amount={monthly} currency={headCurrency} /></span>
              <span className="text-sm text-muted-foreground">{formatCurrency(Math.round(monthly * 12), headCurrency)} a year</span>
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <StatusChip soft>{active.length} active</StatusChip>
              <StatusChip>Yearly plans counted per month</StatusChip>
              {usd == null && totals.length > 1 && <StatusChip>{totals.map((t) => formatCurrency(t.monthly, t.currency)).join(" + ")}</StatusChip>}
            </div>
          </section>

          {looks.length > 0 && (
            <>
              <SetupCard icon={AlertTriangle} title="Needs a look" help="Trials ending and price rises" end={<HeaderChip>{looks.length}</HeaderChip>} bodyClassName="space-y-0 p-0">
                {looks.map((a) => {
                  const s = subs.find((x) => x.id === a.id)!;
                  return (
                    <div key={`${a.kind}-${a.id}`} className="flex items-center gap-3 border-t p-3 first:border-0">
                      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", a.kind === "trial" ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" : "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300")}>
                        {a.kind === "trial" ? <Clock className="h-5 w-5" /> : <TrendingUp className="h-5 w-5" />}
                      </span>
                      <Button type="button" variant="ghost" onClick={() => open(s)} className="h-auto min-w-0 flex-1 flex-col items-start justify-start whitespace-normal p-0 text-left font-normal hover:bg-transparent md:h-auto">
                        <span className="block text-sm font-semibold">{a.name}</span>
                        <span className="block text-sm text-muted-foreground">{a.text}</span>
                      </Button>
                      {s.cancel_url && <a href={s.cancel_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-semibold hover:bg-accent">Cancel link</a>}
                    </div>
                  );
                })}
              </SetupCard>
            </>
          )}

          <SetupCard icon={Clock} title="Coming up" help="Due in the next 30 days" end={active.length > 0 ? <HeaderAction onClick={download}><CalendarPlus className="h-3.5 w-3.5" /> Add to my calendar</HeaderAction> : undefined} bodyClassName="space-y-0 p-0">
          {soon.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nothing is due in the next 30 days.</p> : (
            <div className="divide-y">
              {soon.map((s) => (
                <Button key={s.id} type="button" variant="ghost" onClick={() => open(s)} className="h-auto min-h-14 w-full justify-start gap-3 whitespace-normal rounded-none p-3 text-left font-normal md:h-auto">
                  <SubLogo logo={s.logo} name={s.name} tone="primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{s.name}</span>
                    <span className="block text-sm text-muted-foreground">{whenText(daysUntil(s, today))} · {cycleLabel(s.cycle).toLowerCase()}{hasPaid ? ` · ${paidLabel(subPaid(s))}` : ""}{s.split_count > 1 ? ` · split ${s.split_count} ways` : ""}</span>
                    <RenewalBar s={s} today={today} />
                  </span>
                  <span className="text-right text-sm font-semibold"><Money amount={myShare(s)} currency={s.currency} />{s.split_count > 1 && <span className="block text-xs font-normal text-muted-foreground">of {formatCurrency(s.price, s.currency)}</span>}</span>
                </Button>
              ))}
            </div>
          )}
          </SetupCard>

          <SetupCard icon={ListChecks} title="All my subscriptions" help="Filter by plan or category" end={<HeaderChip>{shown.length}</HeaderChip>}>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
            {FILTERS.map((f) => (
              <ToggleChip key={f} on={filter === f} onClick={() => setFilter(f)}>{f}</ToggleChip>
            ))}
            {categories.map((c) => (
              <ToggleChip key={c} on={category === c} onClick={() => setCategory(category === c ? null : c)}>{c}</ToggleChip>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{subs.length === 0 ? "Add your first subscription, or import a CSV file." : "Nothing matches this filter."}</p>
          ) : (
            <div className="-mx-4 divide-y border-y">
              {shown.map((s) => (
                <Button key={s.id} type="button" variant="ghost" onClick={() => open(s)} className="h-auto min-h-14 w-full justify-start gap-3 whitespace-normal rounded-none p-3 text-left font-normal md:h-auto">
                  <SubLogo logo={s.logo} name={s.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{s.name}{s.status !== "active" && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{s.status}</span>}</span>
                    <span className="block text-sm text-muted-foreground">{cycleLabel(s.cycle)} · next {formatDate(nextDue(s, today))}</span>
                    <RenewalBar s={s} today={today} />
                  </span>
                  <span className="text-sm font-semibold"><Money amount={myShare(s)} currency={s.currency} /></span>
                </Button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between rounded-xl border bg-muted/40 p-3 text-sm text-muted-foreground">
            <span>Import a CSV with columns: name, price, currency, billing, date.</span>
            <Button type="button" variant="tint" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> Import</Button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Import a CSV file" onChange={(e) => void onCsv(e.target.files?.[0])} />
          </div>
          </SetupCard>
        </>
      )}

      {editing && form && createPortal(
        <div className="app-frame fixed inset-0 z-[60] flex items-end justify-center bg-black/50 md:items-center md:p-4" role="dialog" aria-modal="true" aria-label={editing.id ? "Edit subscription" : "Add a subscription"}>
          <div className="flex max-h-full w-full max-w-lg flex-col rounded-t-2xl bg-background md:rounded-2xl">
            <div className="flex shrink-0 items-center justify-between px-5 pt-4">
              <h2 className="text-lg font-bold">{editing.id ? "Edit subscription" : "Add a subscription"}</h2>
              <Button type="button" variant="ghost" size="icon" onClick={() => setEditing(null)} aria-label="Close"><X className="h-5 w-5" /></Button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-3">
            <label className={field}>Name<Input value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={80} /></label>
            {hasLogo && <SubLogoChoice name={form.name} library={library} logo={logo} website={website} isNew={!editing.id} onChange={(v) => { if (v.logo !== undefined) setLogo(v.logo); if (v.website !== undefined) setWebsite(v.website); }} />}
            <div className="grid grid-cols-2 gap-3">
              <label className={field}>Price<Input inputMode="decimal" value={form.price} onChange={(e) => set("price", e.target.value)} /></label>
              <label className={field}>Currency
                <Select value={form.currency} onChange={(e) => set("currency", e.target.value)} className="w-auto h-10 rounded-lg border border-input bg-background px-3 text-sm">
                  {[...new Set([form.currency, ...CURRENCIES.map((c) => c.code)])].map((c) => <option key={c}>{c}</option>)}
                </Select>
              </label>
            </div>
            <div>
              <span className="mb-1.5 block text-sm font-medium">Billed</span>
              <Tabs label="Billed" semantics="group" fullWidth value={form.cycle} onChange={(k) => set("cycle", k as typeof form.cycle)} options={CYCLES.map((c) => ({ id: c.key, label: c.label }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className={field}>Next payment<Input type="date" value={form.next_payment} onChange={(e) => set("next_payment", e.target.value)} /></label>
              <label className={field}>Free trial ends<Input type="date" value={form.trial_ends} onChange={(e) => set("trial_ends", e.target.value)} /></label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className={field}>Split between (people)<Input inputMode="numeric" value={form.split_count} onChange={(e) => set("split_count", e.target.value)} /></label>
              <label className={field}><span className="flex items-center gap-1"><Bell className="h-3.5 w-3.5" /> Remind me (days before)</span><Input inputMode="numeric" value={form.remind_days} onChange={(e) => set("remind_days", e.target.value)} /></label>
            </div>
            {hasPaid && <PaidWithPicker value={paid} onChange={(v) => v && setPaid(v)} required remember={false} />}
            <label className={field}>Category<Input value={form.category} onChange={(e) => set("category", e.target.value)} maxLength={40} placeholder="Streaming, Software…" /></label>
            <label className={field}>Cancel link<Input value={form.cancel_url} onChange={(e) => set("cancel_url", e.target.value)} placeholder="https://" /></label>
            <label className={field}>Notes<Input value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={500} /></label>
            {editingSub && editingSub.price_history.length > 1 && (
              <div className="rounded-xl border p-3 text-sm">
                <p className="mb-1 font-semibold">Price history</p>
                {[...editingSub.price_history].reverse().map((h) => <p key={h.at} className="flex justify-between text-muted-foreground"><span>{h.at}</span><span><Money amount={h.price} currency={editingSub.currency} /></span></p>)}
              </div>
            )}
            {editingSub && (
              <div className="grid grid-cols-2 gap-2">
                {editingSub.status === "active"
                  ? <Button variant="outline" onClick={() => void setStatus(editingSub, "paused").then(() => setEditing(null))}>Pause</Button>
                  : <Button variant="outline" onClick={() => void setStatus(editingSub, "active").then(() => setEditing(null))}>Resume</Button>}
                <Button variant="outline" onClick={() => void setStatus(editingSub, "cancelled").then(() => setEditing(null))}>Mark cancelled</Button>
                {editingSub.cancel_url && <a href={editingSub.cancel_url} target="_blank" rel="noopener noreferrer" className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border text-sm font-semibold hover:bg-accent"><ExternalLink className="h-4 w-4" /> Open cancel page</a>}
                <Button variant="destructive" className="col-span-2" onClick={() => void remove(editingSub)}>Delete</Button>
              </div>
            )}
            </div>
            <div className="shrink-0 space-y-2 border-t px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              {formError && <p role="alert" className="text-sm font-medium text-destructive">{formError}</p>}
              <Button onClick={save} disabled={saving} className="h-12 w-full text-base">{saving ? "Saving…" : "Save"}</Button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
