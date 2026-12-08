"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, UsersRound } from "lucide-react";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Chip, Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { balanceOf, proRate, type LedgerLine } from "@/lib/leave/allowance";
import { LedgerHistory } from "@/components/leave/LedgerHistory";
import { fmtDays } from "@/lib/leave/days";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { canEditBalanceOf } from "@/lib/leave/permissions";
import type { MemberRow, OrgState } from "@/lib/leave/use-leave";
import { personDetail, personName } from "@/lib/leave/person";
import { EditIdentity } from "@/components/leave/PersonFields";

type Line = LedgerLine & { member_id: string };
type Past = { member_id: string; year: number; vacation_days: number; sick_days: number; note: string | null };
const nameOf = personName;
/** Whole or half days only, 0 to max. NaN means "not a valid number", null means empty. */
const toDays = (v: string, max = 100): number | null => { if (v.trim() === "") return null; const n = Number(v.replace(",", ".")); return Number.isFinite(n) && n >= 0 && n <= max && n * 2 === Math.floor(n * 2) ? n : NaN; };
/** Whole years in the company at the end of the chosen year. */
export const yearsIn = (start: string, year: number) => Math.max(0, year - Number(start.slice(0, 4)));

/** Every person with their days for one year: given, carried, bonus for no sick leave, extra for years of service, taken and left. Owner and HR; each person's days can be changed here. */
export function StaffTab({ s }: { s: OrgState }) {
  const thisYear = Number(s.today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [lines, setLines] = useState<Line[]>([]);
  const [past, setPast] = useState<Past[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const org = s.org!;

  const load = useCallback(async () => {
    const supabase = createClient();
    const [l, p] = await Promise.all([
      supabase.from("leave_ledger").select("member_id, kind, days").eq("org_id", org.id).eq("year", year).limit(5000),
      supabase.from("leave_history").select("member_id, year, vacation_days, sick_days, note").eq("org_id", org.id).eq("year", year).limit(1000),
    ]);
    setLines(((l.data ?? []) as unknown as Line[]).map((x) => ({ ...x, days: Number(x.days) })));
    setPast(((p.data ?? []) as unknown as Past[]).map((x) => ({ ...x, vacation_days: Number(x.vacation_days), sick_days: Number(x.sick_days) })));
    setLoading(false);
  }, [org.id, year]);
  useEffect(() => { setLoading(true); void load(); }, [load]);

  const people = useMemo(() => s.members.filter((m) => m.status !== "removed" && m.role !== "view").sort((a, b) => a.email.localeCompare(b.email)), [s.members]);
  const sickIn = useMemo(() => {
    const out = new Map<string, number>();
    for (const x of s.sick) if ((x.status === "reported" || x.status === "confirmed") && x.from_date.slice(0, 4) === String(year)) out.set(x.member_id, (out.get(x.member_id) ?? 0) + x.days);
    for (const h of past) out.set(h.member_id, (out.get(h.member_id) ?? 0) + h.sick_days);
    return out;
  }, [s.sick, past, year]);
  const years = [thisYear + 1, thisYear, thisYear - 1, thisYear - 2, thisYear - 3].filter((y) => y <= thisYear + 1);
  const editing = people.find((m) => m.id === open) ?? null;

  return (
    <div className="space-y-3" data-testid="leave-staff">
      <div className="flex items-end gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">Each person&apos;s days for the year. Tap a person to change their days, add extra days for years of service, or enter leave taken before the app.</p>
        <Field id="st-year" label="Year" className="w-28"><Select id="st-year" value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-11" data-testid="st-year">{years.map((y) => <option key={y} value={y}>{y}</option>)}</Select></Field>
      </div>
      <Msg error={error} note={note} />
      {loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : people.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Nobody to show yet. Add people under People.</p> : (
        <SetupCard icon={UsersRound} title="Staff" help={`Days for ${year}, person by person`} end={<HeaderChip>{people.length}</HeaderChip>} bodyClassName="space-y-0 p-0">
        <ul className="divide-y" data-testid="st-list">
          {people.map((m) => {
            const mine = lines.filter((l) => l.member_id === m.id);
            const b = balanceOf(mine);
            const served = yearsIn(m.start_date, year);
            const sick = sickIn.get(m.id) ?? 0;
            return (
              <li key={m.id}>
                <Button type="button" variant="ghost" onClick={() => setOpen(m.id)} className="h-auto w-full justify-start gap-3 whitespace-normal rounded-none px-4 py-3 text-left font-normal md:h-auto" data-testid="st-row">
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-sm">{nameOf(m)}</b>
                    {personDetail(m) && <span className="block truncate text-xs text-muted-foreground" data-testid="st-detail">{personDetail(m)}</span>}
                    <span className="block text-xs text-muted-foreground">{served === 0 ? "Started this year" : `${served} year${served === 1 ? "" : "s"} in the company`} · {fmtDays(b.given)} days a year{b.carried ? `, ${fmtDays(b.carried)} carried` : ""}</span>
                    <span className="mt-1.5 flex flex-wrap gap-1.5">
                      {b.extra > 0 && <Chip tone="good">+{fmtDays(b.extra)} years of service</Chip>}
                      {b.bonus > 0 && <Chip tone="good">+{fmtDays(b.bonus)} no sick leave</Chip>}
                      {b.taken > 0 && <Chip>{fmtDays(b.taken)} taken</Chip>}
                      {sick > 0 && <Chip>{fmtDays(sick)} sick</Chip>}
                    </span>
                  </span>
                  <span className="text-right"><b className="block text-lg leading-none">{fmtDays(b.left)}</b><span className="text-xs text-muted-foreground">left</span></span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
        </SetupCard>
      )}
      {editing && (
        <BottomSheet title={nameOf(editing)} onClose={() => setOpen(null)} testId="st-sheet" tall>
          <EditStaff key={`${editing.id}-${year}`} s={s} m={editing} year={year} lines={lines.filter((l) => l.member_id === editing.id)} past={past.find((p) => p.member_id === editing.id) ?? null}
            onSaved={async (msg) => { setNote(msg); setError(null); await Promise.all([load(), s.reload()]); }} onError={(m) => { setError(m); setNote(null); }} />
        </BottomSheet>
      )}
    </div>
  );
}

function EditStaff({ s, m, year, lines, past, onSaved, onError }: { s: OrgState; m: MemberRow; year: number; lines: Line[]; past: Past | null; onSaved: (msg: string) => Promise<void>; onError: (m: string | null) => void }) {
  const mine = s.me!;
  const thisYear = Number(s.today.slice(0, 4));
  const same = m.user_id != null && m.user_id === mine.user_id;
  const may = canEditBalanceOf(mine, same);
  const b = balanceOf(lines);
  const [start, setStart] = useState(m.start_date);
  const [days, setDays] = useState(m.days_per_year == null ? "" : String(m.days_per_year));
  const [carried, setCarried] = useState(String(b.carried));
  const [extra, setExtra] = useState(String(m.extra_days ?? 0));
  const [from, setFrom] = useState(String(m.extra_from ?? thisYear));
  const [vac, setVac] = useState(past ? String(past.vacation_days) : "");
  const [sick, setSick] = useState(past ? String(past.sick_days) : "");
  const [why, setWhy] = useState(past?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<string | null>(null);
  const supabase = createClient();
  const done = async (r: { error: { message: string } | null }, msg: string) => {
    setBusy(false);
    if (r.error) { const t = leaveMessage(leaveCode(r.error.message)); setLocal(t); return onError(t); }
    setLocal(null); await onSaved(msg);
  };

  const saveStart = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { const t = "Pick the date the person joined."; setLocal(t); return onError(t); }
    setBusy(true); onError(null);
    await done(await supabase.rpc("leave_set_start", { p_member: m.id, p_start: start }), `Saved the start date for ${m.email}.`);
  };
  const saveDays = async () => {
    const d = toDays(days), c = toDays(carried);
    if ((d != null && Number.isNaN(d)) || c == null || Number.isNaN(c)) { const t = "Days must be whole or half days from 0 to 100."; setLocal(t); return onError(t); }
    setBusy(true); onError(null);
    await done(await supabase.rpc("leave_update_member", {
      p_member: m.id, p_year: year, p_allowance: d != null ? proRate(d, m.start_date, year) : null, p_carried: c, p_days_per_year: year === thisYear ? d : null,
    }), `Saved the days for ${m.email}.`);
  };
  const saveExtra = async () => {
    const e = toDays(extra, 50), f = Number(from);
    if (e == null || Number.isNaN(e)) { const t = "Extra days must be whole or half days from 0 to 50."; setLocal(t); return onError(t); }
    setBusy(true); onError(null);
    await done(await supabase.rpc("leave_set_extra", { p_member: m.id, p_days: e, p_from: e > 0 ? f : null }), e > 0 ? `${m.email} gets ${fmtDays(e)} extra days a year from ${f}.` : `Extra days removed for ${m.email}.`);
  };
  const savePast = async () => {
    const v = toDays(vac, 366) ?? 0, k = toDays(sick, 366) ?? 0;
    if (Number.isNaN(v) || Number.isNaN(k)) { const t = "Use whole or half days from 0 up."; setLocal(t); return onError(t); }
    setBusy(true); onError(null);
    await done(await supabase.rpc("leave_enter_history", { p_member: m.id, p_year: year, p_vacation: v, p_sick: k, p_note: why.trim() || null }), `Saved the leave ${m.email} took in ${year}.`);
  };

  const yearsNow = yearsIn(m.start_date, year);
  const fullYear = m.days_per_year ?? s.org!.default_days;
  return (
    <div className="space-y-5 pb-4" data-testid="st-editor">
      <Msg error={local} />
      <p className="text-sm text-muted-foreground">{yearsNow === 0 ? "In the company less than a year." : `${yearsNow} year${yearsNow === 1 ? "" : "s"} in the company in ${year}.`} {fmtDays(b.left)} days left in {year}.</p>
      {!may && <p className="rounded-xl bg-muted p-3 text-sm">Only the owner can change your own days.</p>}
      <LedgerHistory memberId={m.id} year={year} tick={lines} title={`What was added to ${year}`} check={{ daysPerYear: m.days_per_year, defaultDays: s.org!.default_days, extraDays: Number(m.extra_days ?? 0), startYear: Number(m.start_date.slice(0, 4)) }} />

      <div className="border-b pb-4"><EditIdentity m={m} may={may} onSaved={onSaved} onError={onError} /></div>

      <section className="space-y-3" aria-labelledby="st-h-start">
        <div><h3 id="st-h-start" className="text-sm font-extrabold">In the company since</h3><p className="text-xs text-muted-foreground">The first year&apos;s days are given from this date. Set the day the person really joined, so a long-time employee gets the full year.</p></div>
        <Field id="st-start" label="Start date"><Input id="st-start" type="date" value={start} max={s.today} onChange={(e) => setStart(e.target.value)} className="h-12" disabled={!may} data-testid="st-start" /></Field>
        {may && fullYear > 0 && b.given > 0 && b.given < fullYear && yearsNow === 0 && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-950 dark:bg-amber-950 dark:text-amber-50" data-testid="st-prorated">Only {fmtDays(b.given)} of {fmtDays(fullYear)} days were given for {year}, because the start date is {m.start_date}. Change it to the real date to give the full year.</p>}
        <Button variant="outline" className="h-11 w-full" disabled={busy || !may || start === m.start_date} onClick={() => void saveStart()} data-testid="st-save-start">Save start date</Button>
      </section>

      <section className="space-y-3 border-t pt-4" aria-labelledby="st-h-days">
        <h3 id="st-h-days" className="text-sm font-extrabold">Days for {year}</h3>
        <div className="grid grid-cols-2 gap-2">
          <Field id="st-days" label="Days a year"><Input id="st-days" inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} className="h-12" disabled={!may} data-testid="st-days" /></Field>
          <Field id="st-carry" label={`Carried in to ${year}`}><Input id="st-carry" inputMode="decimal" value={carried} onChange={(e) => setCarried(e.target.value)} className="h-12" disabled={!may} data-testid="st-carry" /></Field>
        </div>
        <Button className="h-11 w-full" disabled={busy || !may} onClick={() => void saveDays()} data-testid="st-save-days">Save days</Button>
      </section>

      <section className="space-y-3 border-t pt-4" aria-labelledby="st-h-extra">
        <div><h3 id="st-h-extra" className="text-sm font-extrabold">Extra days for years in the company</h3><p className="text-xs text-muted-foreground">Added on top of the yearly days, every year from the year you choose. For example 2 days from 2027 gives 2 extra days in 2027, 2028 and so on. Earlier years keep what they had.</p></div>
        <div className="grid grid-cols-2 gap-2">
          <Field id="st-extra" label="Extra days a year"><Input id="st-extra" inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} className="h-12" disabled={!may} data-testid="st-extra" /></Field>
          <Field id="st-from" label="From year"><Input id="st-from" inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value)} className="h-12" disabled={!may} data-testid="st-from" /></Field>
        </div>
        <Button variant="outline" className="h-11 w-full" disabled={busy || !may} onClick={() => void saveExtra()} data-testid="st-save-extra">Save extra days</Button>
      </section>

      <section className="space-y-3 border-t pt-4" aria-labelledby="st-h-past">
        <div><h3 id="st-h-past" className="text-sm font-extrabold">Leave taken in {year} before the app</h3><p className="text-xs text-muted-foreground">Vacation days come off the balance. Sick days are kept for the record. Saving again replaces what was entered, it does not add.</p></div>
        <div className="grid grid-cols-2 gap-2">
          <Field id="st-vac" label="Vacation days taken"><Input id="st-vac" inputMode="decimal" value={vac} onChange={(e) => setVac(e.target.value)} className="h-12" data-testid="st-vac" /></Field>
          <Field id="st-sick" label="Sick days taken"><Input id="st-sick" inputMode="decimal" value={sick} onChange={(e) => setSick(e.target.value)} className="h-12" data-testid="st-sick" /></Field>
        </div>
        <Field id="st-why" label="Note (optional)"><Input id="st-why" value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} className="h-12" /></Field>
        <Button variant="outline" className="h-11 w-full" disabled={busy} onClick={() => void savePast()} data-testid="st-save-past">Save past leave</Button>
      </section>
    </div>
  );
}
