"use client";

import { useMemo, useRef, useState } from "react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Back, Title } from "@/components/personal/FixedCosts";
import { CalendarDays, CalendarPlus, FileUp, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeaderAction, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { COUNTRIES, countryName } from "@/lib/holidays/countries";
import { parseHolidayFile, type ParsedHolidays } from "@/lib/holidays/file";
import { shortDate } from "@/lib/holidays/format";
import { useHolidays } from "@/lib/holidays/use-holidays";

const SETUP = "Holidays are not set up yet. Run supabase/migration_holidays.sql in the Supabase SQL Editor, then reload this page.";
const REASON: Record<string, string> = {
  unavailable: "There is no holiday list for that country and year. Upload a calendar file or add the days yourself.",
  offline: "Couldn't reach the holiday list. Try again in a moment.",
  setup: SETUP,
  bad_request: "Pick a country and a year from the lists.",
};

/** Where the national holidays are managed: the country, an import for a year, a calendar file, single days. The same list feeds the vacation tracker. */
export function HolidaysPage() {
  const h = useHolidays();
  const thisYear = Number(h.today.slice(0, 4));
  const [year, setYear] = useState(thisYear + 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [file, setFile] = useState<ParsedHolidays | null>(null);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [confirmYear, setConfirmYear] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const byYear = useMemo(() => {
    const m = new Map<number, typeof h.rows>();
    for (const r of h.rows) { const y = Number(r.date.slice(0, 4)); m.set(y, [...(m.get(y) ?? []), r]); }
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [h.rows]);

  const fail = (m: string) => setError(/does not exist|schema cache|relation/i.test(m) ? SETUP : "Could not save. Try again.");
  const uid = async () => (await createClient().auth.getSession()).data.session?.user.id ?? null;

  async function saveCountry(code: string) {
    const u = await uid(); if (!u) return;
    setError(null); setNote(null);
    const r = await createClient().from("holiday_settings").upsert({ user_id: u, country: code, updated_at: new Date().toISOString() });
    if (r.error) return fail(r.error.message);
    await h.reload();
  }
  async function importYear() {
    setBusy(true); setError(null); setNote(null);
    try {
      const r = await fetch("/api/holidays/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ country: h.country, year }) });
      const j = (await r.json().catch(() => ({}))) as { added?: number; total?: number; error?: string };
      if (!r.ok) setError(REASON[j.error ?? ""] ?? "Could not import. Try again.");
      else setNote(j.added ? `Added ${j.added} holiday${j.added === 1 ? "" : "s"} for ${year}.` : `${year} is already complete.`);
      await h.reload();
    } catch { setError(REASON.offline); }
    setBusy(false);
  }
  async function pickFile(f: File | undefined) {
    setError(null); setNote(null); setFile(null);
    if (!f) return;
    if (f.size > 600_000) return setError("That file is too big for a holiday list.");
    const parsed = parseHolidayFile(await f.text());
    if (parsed.days.length === 0) return setError("No holidays found in that file. Use a calendar file (.ics) or one holiday per line, like 2027-01-25, Betico Croes Day.");
    setFile(parsed);
  }
  async function addFile() {
    const u = await uid(); if (!u || !file) return;
    setBusy(true); setError(null);
    const r = await createClient().from("holidays").upsert(file.days.map((d) => ({ user_id: u, holiday_date: d.date, name: d.name, country: h.country, source: "file" })), { onConflict: "user_id,holiday_date,name", ignoreDuplicates: true });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setNote(`Added ${file.days.length} holiday${file.days.length === 1 ? "" : "s"} from the file.`); setFile(null);
    if (picker.current) picker.current.value = "";
    await h.reload();
  }
  async function addOne(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return setError("Enter a name.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Pick a date.");
    const u = await uid(); if (!u) return;
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().from("holidays").upsert({ user_id: u, holiday_date: date, name: n.slice(0, 120), country: h.country, source: "manual" }, { onConflict: "user_id,holiday_date,name", ignoreDuplicates: true });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setName(""); setDate(""); setNote("Holiday added.");
    await h.reload();
  }
  async function remove(id: string) {
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().from("holidays").delete().eq("id", id);
    setBusy(false);
    if (r.error) return fail(r.error.message);
    await h.reload();
  }
  async function removeYear(y: number) {
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().from("holidays").delete().gte("holiday_date", `${y}-01-01`).lte("holiday_date", `${y}-12-31`);
    setBusy(false); setConfirmYear(null);
    if (r.error) return fail(r.error.message);
    await h.reload();
  }

  return (
    <div className={`${PAGE_WIDTH.wide} space-y-3 p-4 pb-28 md:p-8`}>
      <Back href="/personal" text="Personal" />
      <Title title="National holidays" sub="Shown on your dashboard. Days that are holidays are not taken off your vacation" icon={CalendarDays} tone="reports" chips={h.rows.length > 0 ? <StatusChip soft>{h.rows.length} holidays</StatusChip> : undefined} />
      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" data-testid="hol-error">{error}</p>}
      {note && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" data-testid="hol-note">{note}</p>}
      {h.setup && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-testid="hol-setup">{SETUP}</p>}
      {h.loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : !h.setup && (
        <div className="space-y-3 lg:grid lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
          <div className="space-y-3">
          <SetupCard icon={Globe} title="Import a country" help="Public holidays for a year" data-testid="hol-import">
            <div className="grid grid-cols-[1fr_96px] gap-2">
              <div><label htmlFor="hol-country" className="mb-1 block text-xs text-muted-foreground">Country</label>
                <Select id="hol-country" value={h.country} onChange={(e) => void saveCountry(e.target.value)} className="h-12">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></div>
              <div><label htmlFor="hol-year" className="mb-1 block text-xs text-muted-foreground">Year</label>
                <Select id="hol-year" value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-12">{[thisYear, thisYear + 1, thisYear + 2].map((y) => <option key={y} value={y}>{y}</option>)}</Select></div>
            </div>
            <Button className="h-11 w-full" disabled={busy} onClick={() => void importYear()} data-testid="hol-import-btn">Import {countryName(h.country)} {year}</Button>
            <p className="text-xs text-muted-foreground">Aruba is worked out in the app for any year. Other countries come from a public holiday list. Days you already have stay as they are. Check the list afterwards: a government can move a date.</p>
          </SetupCard>

          <SetupCard icon={FileUp} title="From a file" help="A calendar file or a text list" data-testid="hol-file">
            <input ref={picker} type="file" accept=".ics,.csv,.txt,text/calendar,text/plain,text/csv" className="block min-h-11 w-full text-sm" onChange={(e) => void pickFile(e.target.files?.[0])} data-testid="hol-file-input" aria-label="Calendar file" />
            {file && (
              <div className="space-y-2" data-testid="hol-file-preview">
                <p className="text-sm">{file.days.length} holiday{file.days.length === 1 ? "" : "s"} found{file.skipped ? `, ${file.skipped} line${file.skipped === 1 ? "" : "s"} skipped` : ""}.</p>
                <ul className="max-h-40 divide-y overflow-auto rounded-xl border text-sm">{file.days.slice(0, 40).map((d) => <li key={d.date + d.name} className="flex justify-between gap-2 px-3 py-2"><span className="min-w-0 truncate">{d.name}</span><span className="shrink-0 text-muted-foreground">{shortDate(d.date)} {d.date.slice(0, 4)}</span></li>)}</ul>
                <Button className="h-11 w-full" disabled={busy} onClick={() => void addFile()} data-testid="hol-file-add">Add {file.days.length} to my list</Button>
              </div>
            )}
            <p className="text-xs text-muted-foreground">A calendar file (.ics), or a text file with one holiday per line, like 2027-01-25, Betico Croes Day. Dates like 25/1/2027 are read day first.</p>
          </SetupCard>

          <form onSubmit={addOne} data-testid="hol-add">
          <SetupCard icon={CalendarPlus} title="Add one day" help="A day that is not on the list">
            <div className="grid grid-cols-[1fr_150px] gap-2">
              <div><label htmlFor="hol-name" className="mb-1 block text-xs text-muted-foreground">Name</label><Input id="hol-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className="h-12" /></div>
              <div><label htmlFor="hol-date" className="mb-1 block text-xs text-muted-foreground">Date</label><Input id="hol-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-12" /></div>
            </div>
            <Button type="submit" variant="outline" className="h-11 w-full" disabled={busy} data-testid="hol-add-btn">Add holiday</Button>
          </SetupCard>
          </form>

          </div>
          <div className="space-y-3">
          {byYear.length === 0 ? <SetupCard icon={CalendarDays} title="Your holidays" help="Nothing here yet" data-testid="hol-empty"><p className="text-sm text-muted-foreground">No holidays yet. Import your country above.</p></SetupCard> : byYear.map(([y, rows]) => (
            <SetupCard key={y} icon={CalendarDays} title={String(y)} help={`${rows.length} holiday${rows.length === 1 ? "" : "s"}`} data-testid="hol-year-list" bodyClassName="space-y-0 px-4 py-0"
              end={confirmYear === y
                ? <span className="flex gap-1"><HeaderAction danger onClick={() => void removeYear(y)} data-testid="hol-clear-yes">Remove {rows.length}</HeaderAction><HeaderAction onClick={() => setConfirmYear(null)}>Keep</HeaderAction></span>
                : <HeaderAction onClick={() => setConfirmYear(y)} data-testid="hol-clear">Remove all</HeaderAction>}>
              <ul className="divide-y">{rows.map((r) => (
                <li key={r.id} className="flex min-h-12 items-center gap-2 py-1 text-sm" data-testid="hol-row">
                  <span className="min-w-0 flex-1"><span className="block truncate">{r.name}</span><span className="block text-xs text-muted-foreground">{shortDate(r.date)}</span></span>
                  <Button type="button" variant="ghost" className="px-2 font-semibold text-primary" disabled={busy} onClick={() => void remove(r.id)} aria-label={`Remove ${r.name}`} data-testid="hol-remove">Remove</Button>
                </li>))}
              </ul>
            </SetupCard>
          ))}
          </div>
        </div>
      )}
    </div>
  );
}
