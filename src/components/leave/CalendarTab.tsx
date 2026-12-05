"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field, Msg, Panel } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { COUNTRIES, countryName } from "@/lib/holidays/countries";
import { shortDate } from "@/lib/holidays/format";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { can } from "@/lib/leave/permissions";
import type { ClosedRow, HolidayRow, OrgState } from "@/lib/leave/use-leave";

const REASON: Record<string, string> = {
  unavailable: "There is no holiday list for that country and year. Add the days yourself.",
  offline: "Couldn't reach the holiday list. Try again in a moment.",
};
const PART_LABEL = { full: "Whole day", am: "Morning", pm: "Afternoon" } as const;

/** Holidays (never taken off anyone's days) and company closed days (taken off everyone once). Everyone reads them; the owner and HR change them. */
export function CalendarTab({ s }: { s: OrgState }) {
  const staff = can(s.me!, "manage_calendar");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="space-y-3" data-testid="leave-calendar">
      <Msg error={error} note={note} testId="cal" />
      <HolidaysPanel s={s} staff={staff} setError={setError} setNote={setNote} />
      <ClosedPanel s={s} staff={staff} setError={setError} setNote={setNote} />
    </div>
  );
}

type Shared = { s: OrgState; staff: boolean; setError: (m: string | null) => void; setNote: (m: string | null) => void };

function HolidaysPanel({ s, staff, setError, setNote }: Shared) {
  const thisYear = Number(s.today.slice(0, 4));
  const org = s.org!;
  const [country, setCountry] = useState(org.country);
  const [year, setYear] = useState(thisYear + 1);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [edit, setEdit] = useState<{ id: string; name: string; date: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const byYear = useMemo(() => {
    const m = new Map<number, HolidayRow[]>();
    for (const r of s.holidays) { const y = Number(r.holiday_date.slice(0, 4)); m.set(y, [...(m.get(y) ?? []), r]); }
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [s.holidays]);
  const db = () => createClient();
  const fail = (m?: string) => setError(leaveMessage(leaveCode(m)));

  async function importYear() {
    setBusy(true); setError(null); setNote(null);
    try {
      const r = await fetch("/api/leave/holidays/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orgId: org.id, country, year }) });
      const j = (await r.json().catch(() => ({}))) as { added?: number; error?: string; code?: string };
      if (!r.ok) setError(REASON[j.code ?? ""] ?? j.error ?? "Could not import. Try again.");
      else setNote(j.added ? `Added ${j.added} holiday${j.added === 1 ? "" : "s"} for ${year}. Check them against your official list.` : `${year} is already complete.`);
    } catch { setError(REASON.offline); }
    setBusy(false);
    await s.reload();
  }
  async function addOne(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return setError("Enter a name.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Pick a date.");
    setBusy(true); setError(null); setNote(null);
    const r = await db().from("leave_holidays").upsert({ org_id: org.id, holiday_date: date, name: n.slice(0, 120), region: country, source: "manual" }, { onConflict: "org_id,holiday_date,name", ignoreDuplicates: true });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setName(""); setDate(""); setNote("Holiday added.");
    await s.reload();
  }
  async function saveEdit() {
    if (!edit) return;
    const n = edit.name.replace(/\s+/g, " ").trim();
    if (!n || !/^\d{4}-\d{2}-\d{2}$/.test(edit.date)) return setError("Enter a name and a date.");
    setBusy(true); setError(null);
    const r = await db().from("leave_holidays").update({ name: n.slice(0, 120), holiday_date: edit.date, source: "manual" }).eq("id", edit.id);
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setEdit(null); await s.reload();
  }
  async function remove(id: string) {
    setBusy(true); setError(null); setNote(null);
    const r = await db().from("leave_holidays").delete().eq("id", id);
    setBusy(false);
    if (r.error) return fail(r.error.message);
    await s.reload();
  }

  return (
    <>
      {staff && (
        <Panel title="Import national holidays" hint="They are never taken off anyone's days. You can edit, remove or add days after importing." testId="leave-hol-import">
          <div className="grid grid-cols-[1fr_96px] gap-2">
            <Field id="lh-country" label="Country"><Select id="lh-country" value={country} onChange={(e) => setCountry(e.target.value)} className="h-12">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
            <Field id="lh-year" label="Year"><Select id="lh-year" value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-12">{[thisYear, thisYear + 1, thisYear + 2].map((y) => <option key={y} value={y}>{y}</option>)}</Select></Field>
          </div>
          <Button className="h-11 w-full" disabled={busy} onClick={() => void importYear()} data-testid="lh-import">Import {countryName(country)} {year}</Button>
          <form onSubmit={addOne} className="space-y-2 border-t pt-3">
            <b className="block text-sm">Add one day</b>
            <div className="grid grid-cols-[1fr_150px] gap-2">
              <Field id="lh-name" label="Name"><Input id="lh-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="lh-name" /></Field>
              <Field id="lh-date" label="Date"><Input id="lh-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-12" data-testid="lh-date" /></Field>
            </div>
            <Button type="submit" variant="outline" className="h-11 w-full" disabled={busy} data-testid="lh-add">Add holiday</Button>
          </form>
        </Panel>
      )}
      {byYear.length === 0 ? <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground" data-testid="lh-empty">No holidays yet.{staff ? " Import your country above." : ""}</p> : byYear.map(([y, rows]) => (
        <section key={y} className="rounded-2xl border bg-card px-4" data-testid="lh-year">
          <div className="flex min-h-12 items-center border-b py-2"><b className="text-[15px]">Holidays {y}</b></div>
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="flex min-h-12 flex-wrap items-center gap-2 py-1 text-sm" data-testid="lh-row">
                {edit?.id === r.id ? (
                  <>
                    <Input aria-label="Name" value={edit.name} maxLength={120} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className="h-11 min-w-0 flex-1" />
                    <Input aria-label="Date" type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} className="h-11 w-40" />
                    <Button className="h-11" disabled={busy} onClick={() => void saveEdit()} data-testid="lh-save">Save</Button>
                    <Button variant="outline" className="h-11" onClick={() => setEdit(null)}>Cancel</Button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1"><span className="block truncate">{r.name}</span><span className="block text-xs text-muted-foreground">{shortDate(r.holiday_date)}</span></span>
                    {staff && <>
                      <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" onClick={() => setEdit({ id: r.id, name: r.name, date: r.holiday_date })} aria-label={`Edit ${r.name}`} data-testid="lh-edit">Edit</button>
                      <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" disabled={busy} onClick={() => void remove(r.id)} aria-label={`Remove ${r.name}`} data-testid="lh-remove">Remove</button>
                    </>}
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function ClosedPanel({ s, staff, setError, setNote }: Shared) {
  const [date, setDate] = useState("");
  const [part, setPart] = useState<ClosedRow["part"]>("full");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const fail = (m?: string) => setError(m && /duplicate|unique/i.test(m) ? "That day is already closed." : leaveMessage(leaveCode(m)));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return setError("Enter a name.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Pick a date.");
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().from("leave_closed_days").insert({ org_id: s.org!.id, closed_date: date, part, name: n.slice(0, 120) });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setName(""); setDate(""); setNote("Closed day added. It comes off everyone's days once.");
    await s.reload();
  }
  async function remove(id: string) {
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().from("leave_closed_days").delete().eq("id", id);
    setBusy(false);
    if (r.error) return fail(r.error.message);
    await s.reload();
  }

  return (
    <>
      {staff && (
        <form onSubmit={add} className="contents">
          <Panel title="Company closed days" hint="Days the whole business is closed. They come off everyone's days once, and a request that includes them does not count them again." testId="leave-closed-add">
            <div className="grid grid-cols-[1fr_150px] gap-2">
              <Field id="lc-name" label="Name"><Input id="lc-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="lc-name" /></Field>
              <Field id="lc-date" label="Date"><Input id="lc-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-12" data-testid="lc-date" /></Field>
            </div>
            <Field id="lc-part" label="Part of the day"><Select id="lc-part" value={part} onChange={(e) => setPart(e.target.value as ClosedRow["part"])} className="h-12" data-testid="lc-part">{(Object.keys(PART_LABEL) as ClosedRow["part"][]).map((p) => <option key={p} value={p}>{PART_LABEL[p]}</option>)}</Select></Field>
            <Button type="submit" variant="outline" className="h-11 w-full" disabled={busy} data-testid="lc-add">Add closed day</Button>
          </Panel>
        </form>
      )}
      {s.closed.length > 0 && (
        <section className="rounded-2xl border bg-card px-4" data-testid="lc-list">
          <div className="flex min-h-12 items-center border-b py-2"><b className="text-[15px]">Closed days</b></div>
          <ul className="divide-y">
            {s.closed.map((r) => (
              <li key={r.id} className="flex min-h-12 items-center gap-2 py-1 text-sm" data-testid="lc-row">
                <span className="min-w-0 flex-1"><span className="block truncate">{r.name}</span><span className="block text-xs text-muted-foreground">{shortDate(r.closed_date)} · {PART_LABEL[r.part]}</span></span>
                {staff && <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" disabled={busy} onClick={() => void remove(r.id)} aria-label={`Remove ${r.name}`} data-testid="lc-remove">Remove</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
