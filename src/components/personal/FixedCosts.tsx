"use client";

import { TileButton } from "@/components/ui/TileButton";
import { Landmark } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Money as AmountText } from "@/components/ui/money";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { setupNeeded } from "@/lib/setup-message";
import { FIXED_COST_COLS, FIXED_COST_COLS_SHARE, FIXED_ENTRY_COLS } from "@/lib/columns";
import {
  CATEGORY_LABEL, KIND_LABEL, MONTHS, INSURANCE_KINDS, HOME_INSURANCE_KINDS, PLATE_KINDS, cleanPlate, cleanName, monthlyAmount, ownShare, shareLines, costName, hasLabel, gamblingState, monthLabel, monthLines, nextYearly, paymentsLeft, readCost, readEntry,
  type FixedCategory, type FixedCost, type FixedEntry, type FixedKind, type FixedLine, type FixedSchedule,
} from "@/lib/personal/fixed-costs";
import { convert, round2, type BudgetCurrency } from "@/lib/personal/money";
import { formatCurrency, todayISO } from "@/lib/utils";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

const label = "mb-1.5 block text-[13px] font-bold";
const field = "h-12 w-full rounded-xl border bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-primary";
const SETUP = setupNeeded("Fixed costs", "migration_fixed_costs.sql");
const isMissing = (m?: string) => /relation|schema cache|does not exist/i.test(m ?? "");
const toNum = (t: string) => { const n = Number(t.trim().replace(",", ".")); return Number.isFinite(n) ? n : NaN; };
const monthStartOf = (iso: string) => `${iso.slice(0, 7)}-01`;

/* ---------------- loading ---------------- */

type Loaded = { costs: FixedCost[]; entries: FixedEntry[]; share: FixedLine[]; missing: boolean; ready: boolean; uid: string | null };

/** Your fixed costs and the card and gambling entries of the last 12 months */
function useFixed(): Loaded & { reload: () => Promise<void> } {
  const [state, setState] = useState<Loaded>({ costs: [], entries: [], share: [], missing: false, ready: false, uid: null });
  const reload = useCallback(async () => {
    const sb = createClient();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return setState((s) => ({ ...s, ready: true }));
    const since = `${Number(todayISO().slice(0, 4)) - 1}-${todayISO().slice(5, 7)}-01`;
    const [c00, e, sh] = await Promise.all([
      sb.from("fixed_costs").select(FIXED_COST_COLS_SHARE).limit(50),
      sb.from("fixed_entries").select(FIXED_ENTRY_COLS).gte("on_date", since).order("on_date", { ascending: false }).limit(500),
      sb.rpc("household_mortgage_share", { p_month: monthStartOf(todayISO()) }), // your part of a partner's mortgage (nothing until it is set up)
    ]);
    // until migration_mortgage_partner.sql is run there is no partner column: read without it
    const c0 = c00.error && /partner_pct/i.test(c00.error.message) ? await sb.from("fixed_costs").select(FIXED_COST_COLS).limit(50) : c00;
    // until migration_license_plates.sql is run there is no label column: read without it
    const c = c0.error && /label/i.test(c0.error.message) ? await sb.from("fixed_costs").select(FIXED_COST_COLS.replace(" label,", "")).limit(50) : c0;
    if (c.error || e.error) return setState({ costs: [], entries: [], share: [], missing: isMissing(c.error?.message ?? e.error?.message), ready: true, uid: session.user.id });
    setState({
      costs: ((c.data ?? []) as unknown as Record<string, unknown>[]).map(readCost).filter((x): x is FixedCost => !!x),
      entries: ((e.data ?? []) as unknown as Record<string, unknown>[]).map(readEntry).filter((x): x is FixedEntry => !!x),
      share: sh.error ? [] : shareLines(sh.data),
      missing: false, ready: true, uid: session.user.id,
    });
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

async function saveCost(uid: string, c: Omit<FixedCost, "id" | "active" | "label"> & { label?: string | null }) {
  const { label, ...rest } = c;
  // the label column only exists after migration_license_plates.sql: send it only for plates
  return createClient().from("fixed_costs").upsert({ user_id: uid, ...rest, ...(label ? { label } : hasLabel(c.kind) ? { label: null } : {}), active: true }, { onConflict: "user_id,kind" });
}
const removeCost = (uid: string, kind: FixedKind) => createClient().from("fixed_costs").delete().eq("user_id", uid).eq("kind", kind);

/* ---------------- small parts ---------------- */

function Back({ href, text }: { href: string; text: string }) {
  return <Link href={href} className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> {text}</Link>;
}
function Title({ title, sub, tile }: { title: string; sub: string; tile?: boolean }) {
  return <><h1 className={`text-2xl font-bold tracking-tight md:text-3xl${tile ? " flex items-center gap-3" : ""}`}>{tile && <TileButton id="fixed" icon={Landmark} tone="fixed" />}{title}</h1><p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{sub}</p></>;
}
function Money({ id, value, onChange, currency, onCurrency, placeholder = "0.00" }: { id: string; value: string; onChange: (v: string) => void; currency: BudgetCurrency; onCurrency: (c: BudgetCurrency) => void; placeholder?: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border bg-background px-3">
      <input id={id} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-12 min-w-0 flex-1 bg-transparent text-lg font-bold tabular-nums outline-none" />
      <div className="flex overflow-hidden rounded-lg border" role="group" aria-label="Currency">
        {(["AWG", "USD"] as const).map((c) => <button key={c} type="button" aria-pressed={currency === c} onClick={() => onCurrency(c)} className={`min-h-10 px-3 text-sm font-semibold ${currency === c ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : ""}`}>{c}</button>)}
      </div>
    </div>
  );
}
const MonthSelect = ({ id, value, onChange }: { id: string; value: number; onChange: (n: number) => void }) => (
  <Select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-12 text-base">{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select>
);
const DaySelect = ({ id, value, onChange }: { id: string; value: number; onChange: (n: number) => void }) => (
  <Select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-12 text-base">{Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}</Select>
);
const Seg = ({ options, value, onChange }: { options: { v: string; t: string }[]; value: string; onChange: (v: string) => void }) => (
  <div className="flex gap-2" role="group">{options.map((o) => <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)} className={`min-h-12 flex-1 rounded-xl border px-2 text-sm font-semibold leading-tight ${value === o.v ? "border-blue-700 bg-blue-700 text-white" : "bg-card"}`}>{o.t}</button>)}</div>
);
const Note = ({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "good" }) => (
  <p className={`rounded-xl px-3 py-2.5 text-[13px] leading-snug ${tone === "good" ? "bg-green-50 text-green-900 dark:bg-green-950 dark:text-green-100" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"}`}>{children}</p>
);

/* ---------------- hub: this month, coming up, set up ---------------- */

const SECTIONS: { cat: FixedCategory; title: string; rows: { kind: FixedKind; href: string }[] }[] = [
  { cat: "loans", title: "Loans", rows: [{ kind: "mortgage", href: "/personal/fixed/mortgage" }, { kind: "car_loan", href: "/personal/fixed/car" }] },
  { cat: "insurances", title: "Insurances and car plate", rows: [{ kind: "home_insurance", href: "/personal/fixed/home-insurance" }, { kind: "car_insurance", href: "/personal/fixed/car" }, { kind: "license_plate", href: "/personal/fixed/car" }] }, // insurances and plates 2 and 3 appear once they are added
  { cat: "cards", title: "Credit card", rows: [{ kind: "credit_card", href: "/personal/fixed/credit-card" }] },
  { cat: "gambling", title: "Limits", rows: [{ kind: "gambling", href: "/personal/fixed/gambling" }] },
];

function status(c: FixedCost | undefined, today: string): string {
  if (!c || !c.active) return "Not set up";
  const f = (n: number) => formatCurrency(n, c.currency);
  if (c.kind === "gambling") return `${f(c.amount)} a month`;
  if (c.schedule === "statement") return "I enter what I spent";
  if (c.schedule === "monthly") return `${f(monthlyAmount(c))} a month${c.end_month ? ` until ${monthLabel(c.end_month)}` : ""}`;
  const n = nextYearly(c, today);
  if (c.schedule === "twice_yearly") return `2 payments, ${[c.due_month, c.due_month2].filter(Boolean).map((m) => MONTHS[(m as number) - 1]).join(" and ")}`;
  return `${f(c.amount)} a year${n ? `, due ${Number(n.date.slice(8, 10))} ${MONTHS[Number(n.date.slice(5, 7)) - 1]}` : ""}`;
}

export function FixedCostsHub() {
  const { costs, entries, share, missing, ready } = useFixed();
  const today = todayISO(), month = monthStartOf(today);
  const by = useMemo(() => new Map(costs.map((c) => [c.kind, c])), [costs]);
  const lines = useMemo(() => [...monthLines(costs, entries, month), ...share], [costs, entries, month, share]);
  const cur: BudgetCurrency = costs.filter((c) => c.currency === "USD").length > costs.filter((c) => c.currency === "AWG").length ? "USD" : "AWG";
  const of = (l: { amount: number; currency: string }) => convert(l.amount, l.currency, cur) ?? 0;
  const fixedLines = lines.filter((l) => l.category !== "gambling");
  const total = round2(fixedLines.reduce((t, l) => t + of(l), 0));
  const coming = costs.map((c) => ({ c, n: nextYearly(c, today) })).filter((x) => x.n && !lines.some((l) => l.kind === x.c.kind)).sort((a, b) => a.n!.date.localeCompare(b.n!.date));

  return (
    <div className={`${PAGE_WIDTH.wide} space-y-3 p-4 pb-28 md:p-8`} data-testid="fixed-hub">
      <Back href="/personal" text="Personal" />
      <Title tile title="Fixed costs" sub="Set a payment once. It is added to your spending for you." />
      {missing && <Alert>{SETUP}</Alert>}
      {ready && !missing && (
        <>
          <Card className="rounded-2xl p-4" data-testid="fixed-month">
            <p className="text-[13px] font-bold text-muted-foreground">Fixed costs this month</p>
            <p className="text-[30px] font-bold leading-tight tabular-nums"><AmountText amount={total} currency={cur} /></p>
            {fixedLines.length === 0 && <p className="text-sm text-muted-foreground">Nothing is due this month yet.</p>}
            {(["loans", "insurances", "cards"] as const).map((cat) => {
              const rows = fixedLines.filter((l) => l.category === cat);
              if (!rows.length) return null;
              return (
                <div key={cat} className="mt-2 border-t pt-2">
                  <div className="flex justify-between text-sm font-bold"><span>{CATEGORY_LABEL[cat]}</span><span className="tabular-nums"><AmountText amount={round2(rows.reduce((t, l) => t + of(l), 0))} currency={cur} /></span></div>
                  {rows.map((l) => <div key={`${l.kind}${l.currency}`} className="flex justify-between py-1 text-sm text-muted-foreground"><span>{costName(by.get(l.kind), l.kind)}</span><span className="tabular-nums"><AmountText amount={of(l)} currency={cur} /></span></div>)}
                </div>
              );
            })}
          </Card>
          {coming.length > 0 && (
            <Card className="rounded-2xl p-4" data-testid="fixed-coming">
              <p className="mb-1 text-sm font-bold">Coming up</p>
              {coming.map(({ c, n }) => <div key={c.kind} className="flex justify-between border-t py-2 text-sm first:border-0"><span>{costName(c)}<span className="block text-xs text-muted-foreground">Due {Number(n!.date.slice(8, 10))} {MONTHS[Number(n!.date.slice(5, 7)) - 1]}</span></span><b className="tabular-nums"><AmountText amount={n!.amount} currency={c.currency} /></b></div>)}
            </Card>
          )}
          {!costs.some((c) => c.active) && (
            <Card className="rounded-2xl p-4" data-testid="fixed-setup">
              <p className="text-sm font-bold">Set up a payment once</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {SECTIONS.flatMap((s) => s.rows).map((r) => (
                  <Link key={r.kind} href={r.href} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`fixed-row-${r.kind}`}><Plus className="h-4 w-4 text-primary" aria-hidden="true" />{costName(undefined, r.kind)}</Link>
                ))}
              </div>
            </Card>
          )}
          {costs.some((c) => c.active) && <div className="lg:grid lg:grid-cols-2 lg:gap-x-6">
          {SECTIONS.map((s) => (
            <section key={s.cat}>
              <h2 className="mb-1 mt-3 text-sm font-bold text-slate-700 dark:text-slate-200">{s.title}</h2>
              <Card className="rounded-2xl px-4">
                {s.rows.flatMap((r) => { const set = r.kind === "license_plate" ? PLATE_KINDS : r.kind === "car_insurance" ? INSURANCE_KINDS : r.kind === "home_insurance" ? HOME_INSURANCE_KINDS : null; return set ? set.filter((k) => k === r.kind || by.get(k)?.active).map((k) => ({ ...r, kind: k as FixedKind })) : [r]; }).map((r) => (
                  <Link key={r.kind} href={r.href} className="flex min-h-14 items-center gap-3 border-t py-2.5 first:border-0 hover:bg-accent/40" data-testid={`fixed-row-${r.kind}`}>
                    <span className="min-w-0 flex-1"><b className="block text-[15px]">{costName(by.get(r.kind), r.kind)}</b><span className="block text-[13px] text-muted-foreground">{status(by.get(r.kind), today)}</span></span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Link>
                ))}
              </Card>
            </section>
          ))}
          </div>}
          <p className="px-1 text-[13px] text-muted-foreground">Monthly payments are added every month until the end date. Yearly bills are added in the month they are due. All of it counts in your monthly budget.</p>
        </>
      )}
    </div>
  );
}

/* ---------------- mortgage and home insurance ---------------- */

export function MonthlyCostForm({ kind }: { kind: "mortgage" | "home_insurance" }) {
  const router = useRouter();
  const { costs, missing, ready, uid } = useFixed();
  const mine = costs.find((c) => c.kind === kind);
  const [amount, setAmount] = useState(""), [interest, setInterest] = useState(""), [partnerOn, setPartnerOn] = useState(false), [pct, setPct] = useState(""), [cur, setCur] = useState<BudgetCurrency>("AWG"), [day, setDay] = useState(1);
  const [start, setStart] = useState(""), [end, setEnd] = useState("");
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false), [filled, setFilled] = useState(false);
  useEffect(() => {
    if (!ready || filled) return;
    setFilled(true);
    if (mine) { setAmount(String(mine.amount)); if (kind === "mortgage" && mine.amount2) setInterest(String(mine.amount2)); if (kind === "mortgage" && mine.partner_pct) { setPartnerOn(true); setPct(String(mine.partner_pct)); } setCur(mine.currency); setDay(mine.day ?? 1); setStart(mine.start_month?.slice(0, 7) ?? ""); setEnd(mine.end_month?.slice(0, 7) ?? ""); }
  }, [ready, filled, mine]);

  const n = toNum(amount);
  const intr = kind === "mortgage" && toNum(interest) > 0 ? round2(toNum(interest)) : 0;
  const pctN = kind === "mortgage" && partnerOn ? Math.round(toNum(pct)) : 0;
  const partnerPct = pctN >= 1 && pctN <= 100 ? pctN : null;
  const draft: FixedCost = { kind, label: null, schedule: "monthly", amount: n > 0 ? n : 0, amount2: kind === "mortgage" ? intr || null : null, partner_pct: partnerPct, currency: cur, day, due_month: null, due_month2: null, start_month: start ? `${start}-01` : null, end_month: end ? `${end}-01` : null, active: true };
  const left = paymentsLeft(draft, todayISO());
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!(n > 0)) return setErr(kind === "mortgage" ? "Type the loan payment the bank takes each month." : "Type how much you pay each month.");
    if (start && end && end < start) return setErr("The last payment cannot be before the start.");
    if (kind === "mortgage" && partnerOn && !partnerPct) return setErr("Type the percent your partner pays, from 1 to 100.");
    if (!uid) return setErr("Sign in again to save.");
    setBusy(true);
    // the partner column only exists after migration_mortgage_partner.sql: send it only when it is used, or to clear one that was set
    const sendPct = kind === "mortgage" && (partnerPct !== null || !!mine?.partner_pct);
    const { error } = await saveCost(uid, { kind, schedule: "monthly", ...(sendPct ? { partner_pct: partnerPct } : {}), amount: round2(n), amount2: kind === "mortgage" && intr > 0 ? intr : null, label: null, currency: cur, day, due_month: null, due_month2: null, start_month: draft.start_month, end_month: draft.end_month });
    setBusy(false);
    if (error) return setErr(isMissing(error.message) ? SETUP : "Could not save. Check your connection.");
    router.push("/personal/fixed");
  };
  const stop = async () => { if (!uid) return; setBusy(true); const { error } = await removeCost(uid, kind); setBusy(false); if (error) return setErr("Could not stop it. Check your connection."); router.push("/personal/fixed"); };

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-3 p-4 pb-28 md:p-8`}>
      <Back href="/personal/fixed" text="Fixed costs" />
      <Title title={KIND_LABEL[kind]} sub="What you pay each month" />
      {(err || missing) && <Alert>{missing ? SETUP : err}</Alert>}
      <form onSubmit={save} className="space-y-3" data-testid="fixed-form">
        <div className="space-y-4 rounded-2xl border bg-card p-4">
          <div><label htmlFor="fx-amount" className={label}>{kind === "mortgage" ? "Loan payment" : "Monthly payment"}</label><Money id="fx-amount" value={amount} onChange={setAmount} currency={cur} onCurrency={setCur} />{kind === "mortgage" && <p className="mt-1 text-xs text-muted-foreground">What the bank takes off the loan each month.</p>}</div>
          {kind === "mortgage" && <div><label htmlFor="fx-interest" className={label}>Interest</label><Money id="fx-interest" value={interest} onChange={setInterest} currency={cur} onCurrency={setCur} /><p className="mt-1 text-xs text-muted-foreground">The interest the bank charges each month. Change it when the bank&apos;s charge changes. Leave empty if there is none.</p></div>}
          {kind === "mortgage" && (
            <div className="space-y-3 border-t pt-4" data-testid="partner-share">
              <div className="flex items-center gap-3"><span className="min-w-0 flex-1"><b className="block text-[15px]">My partner pays part of it</b><span className="text-[13px] text-muted-foreground">Your budget counts only your share.</span></span><Switch checked={partnerOn} onChange={(v) => { setPartnerOn(v); if (v && !pct) setPct("50"); }} label="My partner pays part of it" /></div>
              {partnerOn && (
                <div>
                  <label htmlFor="fx-pct" className={label}>Partner pays</label>
                  <div className="flex items-center gap-2"><input id="fx-pct" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/\D/g, "").slice(0, 3))} className={`${field} w-28`} data-testid="partner-pct" /><span className="text-base font-semibold">%</span></div>
                  <p className="mt-1 text-xs text-muted-foreground">If your partner is in your <Link href="/personal/household" className="font-semibold text-primary underline">Household</Link>, their budget counts their part too.</p>
                </div>
              )}
            </div>
          )}
          <div><label htmlFor="fx-day" className={label}>Paid on day of the month</label><DaySelect id="fx-day" value={day} onChange={setDay} /></div>
          <div><label htmlFor="fx-start" className={label}>Started</label><input id="fx-start" type="month" value={start} onChange={(e) => setStart(e.target.value)} className={field} /></div>
          <div><label htmlFor="fx-end" className={label}>Last payment</label><input id="fx-end" type="month" value={end} onChange={(e) => setEnd(e.target.value)} className={field} /><p className="mt-1 text-xs text-muted-foreground">Leave empty if you do not know.</p></div>
        </div>
        {n > 0 && <Note tone="good"><span data-testid="fixed-preview">Adds <b><AmountText amount={ownShare(draft, round2(n + intr))} currency={cur} /></b>{partnerPct ? <> (your {100 - partnerPct}%)</> : null}{intr > 0 ? <> (loan <AmountText amount={n} currency={cur} /> and interest <AmountText amount={intr} currency={cur} />)</> : null} to your spending every month{draft.end_month ? <> until <b>{monthLabel(draft.end_month)}</b>{left ? <>. {left.count} payment{left.count === 1 ? "" : "s"} left, {formatCurrency(left.total, cur)} in total</> : null}</> : null}.</span>{partnerPct ? <span className="mt-1 block" data-testid="partner-preview">Your partner&apos;s budget counts <b><AmountText amount={round2(round2(n + intr) - ownShare(draft, round2(n + intr)))} currency={cur} /></b> ({partnerPct}%).</span> : null}</Note>}
        <Button type="submit" className="h-12 w-full text-base" disabled={busy || !ready || missing} data-testid="fixed-save">Save</Button>
        {mine && <Button type="button" variant="outline" className="h-12 w-full" disabled={busy} onClick={stop} data-testid="fixed-stop">Stop this payment</Button>}
      </form>
    </div>
  );
}

/* ---------------- home insurance: up to three, paid each month ---------------- */

type HomeInsDraft = { kind: FixedKind; name: string; amount: string; cur: BudgetCurrency; day: number; start: string; end: string };
const newHomeIns = (kind: FixedKind): HomeInsDraft => ({ kind, name: "", amount: "", cur: "AWG", day: 1, start: "", end: "" });

export function HomeInsuranceForm() {
  const router = useRouter();
  const { costs, missing, ready, uid } = useFixed();
  const [items, setItems] = useState<HomeInsDraft[]>([newHomeIns("home_insurance")]);
  const [removing, setRemoving] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false), [filled, setFilled] = useState(false);
  const set = (i: number, patch: Partial<HomeInsDraft>) => setItems((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  useEffect(() => {
    if (!ready || filled) return;
    setFilled(true);
    const mine = HOME_INSURANCE_KINDS.map((k) => costs.find((c) => c.kind === k && c.active)).filter((x): x is FixedCost => !!x);
    if (mine.length) setItems(mine.map((c) => ({ kind: c.kind, name: c.label ?? "", amount: String(c.amount), cur: c.currency, day: c.day ?? 1, start: c.start_month?.slice(0, 7) ?? "", end: c.end_month?.slice(0, 7) ?? "" })));
  }, [ready, filled, costs]);

  const nextKind = HOME_INSURANCE_KINDS.find((k) => !items.some((x) => x.kind === k));
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!uid) return setErr("Sign in again to save.");
    const jobs: PromiseLike<{ error: { message: string } | null }>[] = [];
    for (let n = 0; n < HOME_INSURANCE_KINDS.length; n++) {
      const d = items.find((x) => x.kind === HOME_INSURANCE_KINDS[n]);
      const title = n === 0 ? "home insurance" : `home insurance ${n + 1}`;
      if (d && d.amount.trim() !== "") {
        const a = toNum(d.amount);
        if (!(a > 0)) return setErr(`Type how much the ${title} costs each month.`);
        if (d.start && d.end && d.end < d.start) return setErr(`The last payment of the ${title} cannot be before the start.`);
        jobs.push(saveCost(uid, { kind: d.kind, label: cleanName(d.name), schedule: "monthly", amount: round2(a), amount2: null, currency: d.cur, day: d.day, due_month: null, due_month2: null, start_month: d.start ? `${d.start}-01` : null, end_month: d.end ? `${d.end}-01` : null }));
      } else if (d && n > 0) return setErr(`Type the ${title} amount, or remove it.`);
      else jobs.push(removeCost(uid, HOME_INSURANCE_KINDS[n]));
    }
    setBusy(true);
    const res = await Promise.all(jobs);
    setBusy(false);
    const bad = res.find((r) => r.error);
    if (bad) return setErr(isMissing(bad.error?.message) ? SETUP : "Could not save. Check your connection.");
    router.push("/personal/fixed");
  };

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-3 p-4 pb-28 md:p-8`}>
      <Back href="/personal/fixed" text="Fixed costs" />
      <Title title="Home insurance" sub="What you pay each month" />
      {(err || missing) && <Alert>{missing ? SETUP : err}</Alert>}
      <form onSubmit={save} className="space-y-3" data-testid="home-ins-form">
        {items.map((d, i) => {
          const id = (b: string) => `${b}-${i + 1}`;
          const title = i === 0 ? "Home insurance" : `Home insurance ${i + 1}`;
          return (
            <div key={d.kind} className="space-y-4 rounded-2xl border bg-card p-4" data-testid={`home-ins-card-${i + 1}`}>
              <div className="flex items-start justify-between gap-3">
                <div><b className="block text-base">{title}</b><span className="text-[13px] text-muted-foreground">{i === 0 ? "Leave empty if you have none." : "Name it so you know which one it is."}</span></div>
                {i > 0 && <button type="button" onClick={() => setRemoving(i)} className="min-h-11 px-1 text-[13px] font-bold text-red-700 dark:text-red-300" data-testid={`home-ins-remove-${i + 1}`}>Remove</button>}
              </div>
              {removing === i && (
                <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950" role="alertdialog" aria-label={`Remove ${title}`}>
                  <b className="block text-[15px]">Remove {costName({ kind: d.kind, label: cleanName(d.name) })}?</b>
                  <p className="text-[13px] text-muted-foreground">Its payments stop counting in your spending once you save. Months already counted stay as they are.</p>
                  <div className="flex gap-2"><button type="button" onClick={() => setRemoving(null)} className="min-h-11 flex-1 rounded-xl border bg-background text-sm font-bold">Keep it</button><button type="button" onClick={() => { setItems((all) => all.filter((_, j) => j !== i)); setRemoving(null); }} className="min-h-11 flex-1 rounded-xl bg-red-600 text-sm font-bold text-white" data-testid={`home-ins-remove-confirm-${i + 1}`}>Remove insurance</button></div>
                </div>
              )}
              <div><label htmlFor={id("hi-name")} className={label}>Name</label><input id={id("hi-name")} value={d.name} maxLength={24} placeholder="Fire" onChange={(e) => set(i, { name: e.target.value })} className={field} data-testid={id("home-ins-name")} /></div>
              <div><label htmlFor={id("hi-amount")} className={label}>Monthly payment</label><Money id={id("hi-amount")} value={d.amount} onChange={(v) => set(i, { amount: v })} currency={d.cur} onCurrency={(c) => set(i, { cur: c })} /></div>
              <div><label htmlFor={id("hi-day")} className={label}>Paid on day of the month</label><DaySelect id={id("hi-day")} value={d.day} onChange={(v) => set(i, { day: v })} /></div>
              <div><label htmlFor={id("hi-end")} className={label}>Last payment</label><input id={id("hi-end")} type="month" value={d.end} onChange={(e) => set(i, { end: e.target.value })} className={field} /><p className="mt-1 text-xs text-muted-foreground">Leave empty if you do not know.</p></div>
            </div>
          );
        })}
        {nextKind ? (
          <>
            <button type="button" onClick={() => setItems((all) => [...all, newHomeIns(nextKind)])} className="min-h-12 w-full rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50 text-[15px] font-extrabold text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200" data-testid="home-ins-add">+ Add another home insurance</button>
            <p className="text-center text-[12.5px] text-muted-foreground">You can add up to 3.</p>
          </>
        ) : <p className="rounded-xl bg-slate-100 px-3 py-3 text-center text-[13.5px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">You have 3 home insurances, the most you can add. Remove one to add another.</p>}
        <Note>Home insurances show under <b>Insurances</b> and count in your monthly budget.</Note>
        <Button type="submit" className="h-12 w-full text-base" disabled={busy || !ready || missing} data-testid="home-ins-save">Save</Button>
      </form>
    </div>
  );
}

/* ---------------- my car: loan, insurance, license plate ---------------- */

type InsDraft = { kind: FixedKind; num: string; amount: string; m: number; day: number; cur: BudgetCurrency };
const newIns = (kind: FixedKind): InsDraft => ({ kind, num: "", amount: "", m: 3, day: 15, cur: "AWG" });

/** One car insurance: which car (optional), the yearly amount, and when it is due */
function InsuranceCard({ d, i, chips, onChange, onRemove, removing, onKeep, onConfirm }: { d: InsDraft; i: number; chips: string[]; onChange: (p: Partial<InsDraft>) => void; onRemove?: () => void; removing: boolean; onKeep: () => void; onConfirm: () => void }) {
  const id = (b: string) => (i === 0 ? b : `${b}-${i + 1}`);
  const title = i === 0 ? "Car insurance" : `Car insurance ${i + 1}`;
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-4" data-testid={`ins-card-${i + 1}`}>
      <div className="flex items-start justify-between gap-3">
        <div><b className="block text-base">{title}</b><span className="text-[13px] text-muted-foreground">Paid once a year. Leave empty if you have none.</span></div>
        {onRemove && <button type="button" onClick={onRemove} className="min-h-11 px-1 text-[13px] font-bold text-red-700 dark:text-red-300" data-testid={`ins-remove-${i + 1}`}>Remove</button>}
      </div>
      {removing && (
        <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950" role="alertdialog" aria-label={`Remove ${title}`}>
          <b className="block text-[15px]">Remove {costName({ kind: d.kind, label: cleanPlate(d.num) })}?</b>
          <p className="text-[13px] text-muted-foreground">Its payments stop counting in your spending once you save. Months already counted stay as they are.</p>
          <div className="flex gap-2"><button type="button" onClick={onKeep} className="min-h-11 flex-1 rounded-xl border bg-background text-sm font-bold">Keep it</button><button type="button" onClick={onConfirm} className="min-h-11 flex-1 rounded-xl bg-red-600 text-sm font-bold text-white" data-testid={`ins-remove-confirm-${i + 1}`}>Remove insurance</button></div>
        </div>
      )}
      <div>
        <label htmlFor={id("car-ins-num")} className={label}>Which car <span className="font-normal text-muted-foreground">(optional)</span></label>
        <input id={id("car-ins-num")} value={d.num} maxLength={16} autoComplete="off" onChange={(e) => onChange({ num: e.target.value.toUpperCase() })} placeholder="P-1234" className={field} />
        {chips.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{chips.map((c) => <button type="button" key={c} onClick={() => onChange({ num: c })} aria-pressed={cleanPlate(d.num) === c} className={`min-h-9 rounded-full px-3 text-[13px] font-bold ${cleanPlate(d.num) === c ? "bg-blue-700 text-white" : "border bg-background"}`}>{c}</button>)}</div>}
        <p className="mt-1 text-xs text-muted-foreground">Tap a plate or type a name. Only you see it.</p>
      </div>
      <div><label htmlFor={id("car-ins")} className={label}>Yearly amount</label><Money id={id("car-ins")} value={d.amount} onChange={(v) => onChange({ amount: v })} currency={d.cur} onCurrency={(c) => onChange({ cur: c })} /></div>
      <div className="grid grid-cols-2 gap-3"><div><label htmlFor={id("car-ins-m")} className={label}>Due month</label><MonthSelect id={id("car-ins-m")} value={d.m} onChange={(v) => onChange({ m: v })} /></div><div><label htmlFor={id("car-ins-d")} className={label}>Day</label><DaySelect id={id("car-ins-d")} value={d.day} onChange={(v) => onChange({ day: v })} /></div></div>
      {d.amount.trim() !== "" && <Note tone="good">Added to your spending in <b>{MONTHS[d.m - 1]}</b>, the month it is due.</Note>}
    </div>
  );
}

type PlateDraft = { kind: FixedKind; num: string; mode: "once" | "twice"; a1: string; a2: string; once: string; m1: number; m2: number; day: number; cur: BudgetCurrency };
const newPlate = (kind: FixedKind): PlateDraft => ({ kind, num: "", mode: "once", a1: "", a2: "", once: "", m1: 6, m2: 12, day: 30, cur: "AWG" });

/** One license plate: its number (optional), how it is paid, and when */
function PlateCard({ d, i, onChange, onRemove, removing, onKeep, onConfirm }: { d: PlateDraft; i: number; onChange: (p: Partial<PlateDraft>) => void; onRemove?: () => void; removing: boolean; onKeep: () => void; onConfirm: () => void }) {
  const id = (b: string) => (i === 0 ? b : `${b}-${i + 1}`);
  const title = i === 0 ? "License plate" : `License plate ${i + 1}`;
  const extra = d.mode === "twice" && toNum(d.a1) > 0 && toNum(d.a2) > 0 && toNum(d.once) > 0 ? round2(toNum(d.a1) + toNum(d.a2) - toNum(d.once)) : null;
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-4" data-testid={`plate-card-${i + 1}`}>
      <div className="flex items-start justify-between gap-3">
        <div><b className="block text-base">{title}</b><span className="text-[13px] text-muted-foreground">Paid every year. Two payments cost a little more.</span></div>
        {onRemove && <button type="button" onClick={onRemove} className="min-h-11 px-1 text-[13px] font-bold text-red-700 dark:text-red-300" data-testid={`plate-remove-${i + 1}`}>Remove</button>}
      </div>
      {removing && (
        <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950" role="alertdialog" aria-label={`Remove ${title}`}>
          <b className="block text-[15px]">Remove {costName({ kind: d.kind, label: cleanPlate(d.num) })}?</b>
          <p className="text-[13px] text-muted-foreground">Its payments stop counting in your spending once you save. Months already counted stay as they are.</p>
          <div className="flex gap-2"><button type="button" onClick={onKeep} className="min-h-11 flex-1 rounded-xl border bg-background text-sm font-bold">Keep it</button><button type="button" onClick={onConfirm} className="min-h-11 flex-1 rounded-xl bg-red-600 text-sm font-bold text-white" data-testid={`plate-remove-confirm-${i + 1}`}>Remove plate</button></div>
        </div>
      )}
      <div>
        <label htmlFor={id("plate-num")} className={label}>Plate number <span className="font-normal text-muted-foreground">(optional)</span></label>
        <input id={id("plate-num")} value={d.num} maxLength={16} autoCapitalize="characters" autoComplete="off" onChange={(e) => onChange({ num: e.target.value.toUpperCase() })} placeholder="P-1234" className={`${field} font-bold tracking-wide`} />
        <p className="mt-1 text-xs text-muted-foreground">So you know which car this payment is for. Only you see it.</p>
      </div>
      <Seg value={d.mode} onChange={(v) => onChange({ mode: v as "once" | "twice" })} options={[{ v: "once", t: "Once a year" }, { v: "twice", t: "Two payments" }]} />
      {d.mode === "once" ? (
        <div className="grid grid-cols-2 gap-3"><div className="col-span-2"><label htmlFor={id("plate-once")} className={label}>Yearly amount</label><Money id={id("plate-once")} value={d.once} onChange={(v) => onChange({ once: v })} currency={d.cur} onCurrency={(c) => onChange({ cur: c })} /></div><div><label htmlFor={id("plate-m1")} className={label}>Due month</label><MonthSelect id={id("plate-m1")} value={d.m1} onChange={(v) => onChange({ m1: v })} /></div><div><label htmlFor={id("plate-d")} className={label}>Day</label><DaySelect id={id("plate-d")} value={d.day} onChange={(v) => onChange({ day: v })} /></div></div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label htmlFor={id("plate-a1")} className={label}>First payment</label><Money id={id("plate-a1")} value={d.a1} onChange={(v) => onChange({ a1: v })} currency={d.cur} onCurrency={(c) => onChange({ cur: c })} /></div>
          <div><label htmlFor={id("plate-m1")} className={label}>Due month</label><MonthSelect id={id("plate-m1")} value={d.m1} onChange={(v) => onChange({ m1: v })} /></div><div><label htmlFor={id("plate-d")} className={label}>Day</label><DaySelect id={id("plate-d")} value={d.day} onChange={(v) => onChange({ day: v })} /></div>
          <div className="col-span-2"><label htmlFor={id("plate-a2")} className={label}>Second payment</label><input id={id("plate-a2")} inputMode="decimal" value={d.a2} onChange={(e) => onChange({ a2: e.target.value })} placeholder="0.00" className={field} /></div>
          <div className="col-span-2"><label htmlFor={id("plate-m2")} className={label}>Second payment month</label><MonthSelect id={id("plate-m2")} value={d.m2} onChange={(v) => onChange({ m2: v })} /></div>
          <div className="col-span-2"><label htmlFor={id("plate-once2")} className={label}>Price if paid once a year (optional)</label><input id={id("plate-once2")} inputMode="decimal" value={d.once} onChange={(e) => onChange({ once: e.target.value })} placeholder="0.00" className={field} /></div>
          {extra != null && extra > 0 && <p className="col-span-2 text-[13px] text-amber-800 dark:text-amber-200">Two payments cost {formatCurrency(extra, d.cur)} more a year.</p>}
        </div>
      )}
      <Note tone="good">Added to your spending in the months each payment is due.</Note>
    </div>
  );
}

export function CarForm() {
  const router = useRouter();
  const { costs, missing, ready, uid } = useFixed();
  const [loanOn, setLoanOn] = useState(false), [loan, setLoan] = useState(""), [loanEnd, setLoanEnd] = useState(""), [loanCur, setLoanCur] = useState<BudgetCurrency>("AWG");
  const [insurances, setInsurances] = useState<InsDraft[]>([newIns("car_insurance")]);
  const [removingIns, setRemovingIns] = useState<number | null>(null);
  const setIns = (i: number, patch: Partial<InsDraft>) => setInsurances((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const [plates, setPlates] = useState<PlateDraft[]>([newPlate("license_plate")]);
  const [removing, setRemoving] = useState<number | null>(null);
  const setPlate = (i: number, patch: Partial<PlateDraft>) => setPlates((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false), [filled, setFilled] = useState(false);

  useEffect(() => {
    if (!ready || filled) return;
    setFilled(true);
    const l = costs.find((c) => c.kind === "car_loan");
    if (l) { setLoanOn(true); setLoan(String(l.amount)); setLoanEnd(l.end_month?.slice(0, 7) ?? ""); setLoanCur(l.currency); }
    const insMine = INSURANCE_KINDS.map((k) => costs.find((c) => c.kind === k && c.active)).filter((x): x is FixedCost => !!x);
    if (insMine.length) setInsurances(insMine.map((i) => ({ ...newIns(i.kind), num: i.label ?? "", amount: String(i.amount), m: i.due_month ?? 3, day: i.day ?? 15, cur: i.currency })));
    const mine = PLATE_KINDS.map((k) => costs.find((c) => c.kind === k && c.active)).filter((x): x is FixedCost => !!x);
    if (mine.length) setPlates(mine.map((p) => ({
      ...newPlate(p.kind), num: p.label ?? "", cur: p.currency, day: p.day ?? 30, m1: p.due_month ?? 6,
      ...(p.schedule === "twice_yearly" ? { mode: "twice" as const, a1: String(p.amount), a2: String(p.amount2 ?? p.amount), m2: p.due_month2 ?? 12 } : { once: String(p.amount) }),
    })));
  }, [ready, filled, costs]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!uid) return setErr("Sign in again to save.");
    const base = { label: null as string | null, amount2: null, due_month: null, due_month2: null, day: null, start_month: null, end_month: null };
    const jobs: PromiseLike<{ error: { message: string } | null }>[] = [];
    if (loanOn) {
      const a = toNum(loan);
      if (!(a > 0)) return setErr("Type the monthly loan payment, or switch the loan off.");
      jobs.push(saveCost(uid, { ...base, kind: "car_loan", schedule: "monthly", amount: round2(a), currency: loanCur, day: 1, end_month: loanEnd ? `${loanEnd}-01` : null }));
    } else jobs.push(removeCost(uid, "car_loan"));
    for (let n = 0; n < INSURANCE_KINDS.length; n++) {
      const d = insurances.find((x) => x.kind === INSURANCE_KINDS[n]);
      const name = n === 0 ? "car insurance" : `car insurance ${n + 1}`;
      if (d && d.amount.trim() !== "") {
        const ia = toNum(d.amount);
        if (!(ia > 0)) return setErr(`Type the yearly ${name} amount.`);
        jobs.push(saveCost(uid, { ...base, kind: d.kind, label: cleanPlate(d.num), schedule: "yearly", amount: round2(ia), currency: d.cur, due_month: d.m, day: d.day }));
      } else if (d && n > 0) return setErr(`Type the ${name} amount, or remove it.`);
      else jobs.push(removeCost(uid, INSURANCE_KINDS[n]));
    }
    for (let n = 0; n < PLATE_KINDS.length; n++) {
      const d = plates.find((x) => x.kind === PLATE_KINDS[n]);
      const name = n === 0 ? "license plate" : `license plate ${n + 1}`;
      const num = d ? cleanPlate(d.num) : null;
      if (d && d.mode === "once" && d.once.trim() !== "") {
        const once = toNum(d.once);
        if (!(once > 0)) return setErr(`Type the ${name} amount.`);
        jobs.push(saveCost(uid, { ...base, kind: d.kind, label: num, schedule: "yearly", amount: round2(once), currency: d.cur, due_month: d.m1, day: d.day }));
      } else if (d && d.mode === "twice" && d.a1.trim() !== "") {
        const a1 = toNum(d.a1), a2 = toNum(d.a2);
        if (!(a1 > 0) || !(a2 > 0)) return setErr(`Type both ${name} payments.`);
        jobs.push(saveCost(uid, { ...base, kind: d.kind, label: num, schedule: "twice_yearly", amount: round2(a1), amount2: round2(a2), currency: d.cur, due_month: d.m1, due_month2: d.m2, day: d.day }));
      } else if (d && n > 0) return setErr(`Type the ${name} amount, or remove it.`);
      else jobs.push(removeCost(uid, PLATE_KINDS[n]));
    }
    setBusy(true);
    const res = await Promise.all(jobs);
    setBusy(false);
    const bad = res.find((r) => r.error);
    if (bad) return setErr(isMissing(bad.error?.message) ? SETUP : "Could not save. Check your connection.");
    router.push("/personal/fixed");
  };

  const nextInsKind = INSURANCE_KINDS.find((k) => !insurances.some((x) => x.kind === k));
  const nextKind = PLATE_KINDS.find((k) => !plates.some((x) => x.kind === k));
  return (
    <div className={`${PAGE_WIDTH.form} space-y-3 p-4 pb-28 md:p-8`}>
      <Back href="/personal/fixed" text="Fixed costs" />
      <Title title="My car" sub="Loan, insurance and license plate" />
      {(err || missing) && <Alert>{missing ? SETUP : err}</Alert>}
      <form onSubmit={save} className="space-y-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-3 lg:space-y-0" data-testid="car-form">
        <div className="space-y-3 rounded-2xl border bg-card p-4">
          <div className="flex items-center gap-3"><span className="min-w-0 flex-1"><b className="block text-base">Car loan</b><span className="text-[13px] text-muted-foreground">Optional. Switch off if it is paid.</span></span><Switch checked={loanOn} onChange={setLoanOn} label="Car loan" /></div>
          {loanOn && (<>
            <div><label htmlFor="car-loan" className={label}>Monthly payment</label><Money id="car-loan" value={loan} onChange={setLoan} currency={loanCur} onCurrency={setLoanCur} /></div>
            <div><label htmlFor="car-loan-end" className={label}>Last payment</label><input id="car-loan-end" type="month" value={loanEnd} onChange={(e) => setLoanEnd(e.target.value)} className={field} /></div>
          </>)}
        </div>
        {insurances.map((d, i) => <InsuranceCard key={d.kind} d={d} i={i} chips={plates.map((x) => cleanPlate(x.num)).filter((x): x is string => !!x)} onChange={(patch) => setIns(i, patch)} onRemove={i > 0 ? () => setRemovingIns(i) : undefined} removing={removingIns === i} onKeep={() => setRemovingIns(null)} onConfirm={() => { setInsurances((all) => all.filter((_, j) => j !== i)); setRemovingIns(null); }} />)}
        <div className="lg:col-span-2">
          {nextInsKind ? (
            <>
              <button type="button" onClick={() => setInsurances((all) => [...all, newIns(nextInsKind)])} className="min-h-12 w-full rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50 text-[15px] font-extrabold text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200" data-testid="ins-add">+ Add another car insurance</button>
              <p className="mt-1 text-center text-[12.5px] text-muted-foreground">You can add up to 3, one for each car.</p>
            </>
          ) : <p className="rounded-xl bg-slate-100 px-3 py-3 text-center text-[13.5px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">You have 3 car insurances, the most you can add. Remove one to add another.</p>}
        </div>
        {plates.map((d, i) => <PlateCard key={d.kind} d={d} i={i} onChange={(patch) => setPlate(i, patch)} onRemove={i > 0 ? () => setRemoving(i) : undefined} removing={removing === i} onKeep={() => setRemoving(null)} onConfirm={() => { setPlates((all) => all.filter((_, j) => j !== i)); setRemoving(null); }} />)}
        <div className="lg:col-span-2">
          {nextKind ? (
            <>
              <button type="button" onClick={() => setPlates((all) => [...all, newPlate(nextKind)])} className="min-h-12 w-full rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50 text-[15px] font-extrabold text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200" data-testid="plate-add">+ Add another license plate</button>
              <p className="mt-1 text-center text-[12.5px] text-muted-foreground">You can add up to 3.</p>
            </>
          ) : <p className="rounded-xl bg-slate-100 px-3 py-3 text-center text-[13.5px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">You have 3 license plates, the most you can add. Remove one to add another.</p>}
        </div>
        <div className="lg:col-span-2"><Note>The loan shows under <b>Loans</b>. The insurance and license plate show under <b>Insurances</b>.</Note></div>
        <Button type="submit" className="h-12 w-full text-base lg:col-span-2" disabled={busy || !ready || missing} data-testid="car-save">Save</Button>
      </form>
    </div>
  );
}

/* ---------------- entries: credit card statements and gambling ---------------- */

function useEntryForm(kind: "card" | "gambling", uid: string | null, reload: () => Promise<void>, defaultCur: BudgetCurrency) {
  const [amount, setAmount] = useState(""), [date, setDate] = useState(todayISO()), [cur, setCur] = useState<BudgetCurrency>(defaultCur);
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    const n = toNum(amount);
    if (!(n > 0)) return setErr("Type the amount.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setErr("Pick the date.");
    if (!uid) return setErr("Sign in again to save.");
    setBusy(true);
    const { error } = await createClient().from("fixed_entries").insert({ user_id: uid, kind, on_date: date, amount: round2(n), currency: cur });
    setBusy(false);
    if (error) return setErr(isMissing(error.message) ? SETUP : "Could not save. Check your connection.");
    setAmount(""); await reload();
  };
  const del = async (id: string) => { const { error } = await createClient().from("fixed_entries").delete().eq("id", id); if (error) setErr("Could not delete it."); else await reload(); };
  return { amount, setAmount, date, setDate, cur, setCur, err, busy, add, del };
}

function EntryList({ rows, onDelete }: { rows: FixedEntry[]; onDelete: (id: string) => void }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">Nothing added yet.</p>;
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-2 border-t py-2 text-sm first:border-0" data-testid="fixed-entry">
          <span>{r.on_date}</span>
          <span className="flex items-center gap-1"><b className="tabular-nums"><AmountText amount={r.amount} currency={r.currency} /></b>
            <button type="button" aria-label={`Delete ${r.on_date}`} onClick={() => r.id && onDelete(r.id)} className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"><Trash2 className="h-4 w-4" aria-hidden="true" /></button></span>
        </li>
      ))}
    </ul>
  );
}

export function CreditCardForm() {
  const router = useRouter();
  const { costs, entries, missing, ready, uid, reload } = useFixed();
  const mine = costs.find((c) => c.kind === "credit_card");
  const [mode, setMode] = useState<"monthly" | "statement">("statement");
  const [amount, setAmount] = useState(""), [cur, setCur] = useState<BudgetCurrency>("AWG"), [day, setDay] = useState(1);
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false), [filled, setFilled] = useState(false);
  const form = useEntryForm("card", uid, reload, cur);
  useEffect(() => {
    if (!ready || filled) return;
    setFilled(true);
    if (mine) { setMode(mine.schedule === "monthly" ? "monthly" : "statement"); if (mine.schedule === "monthly") { setAmount(String(mine.amount)); setCur(mine.currency); setDay(mine.day ?? 1); } }
  }, [ready, filled, mine]);

  const save = async (kind: FixedSchedule) => {
    setErr(null);
    if (!uid) return setErr("Sign in again to save.");
    let body: Omit<FixedCost, "id" | "active">;
    if (kind === "monthly") {
      const n = toNum(amount);
      if (!(n > 0)) return setErr("Type the amount that is deducted each month.");
      body = { kind: "credit_card", schedule: "monthly", amount: round2(n), amount2: null, label: null, currency: cur, day, due_month: null, due_month2: null, start_month: null, end_month: null };
    } else body = { kind: "credit_card", schedule: "statement", amount: 0, amount2: null, currency: "AWG", day: null, due_month: null, due_month2: null, start_month: null, end_month: null };
    setBusy(true);
    const { error } = await saveCost(uid, body);
    setBusy(false);
    if (error) return setErr(isMissing(error.message) ? SETUP : "Could not save. Check your connection.");
    if (kind === "monthly") router.push("/personal/fixed"); else await reload();
  };
  const stop = async () => { if (!uid) return; setBusy(true); const { error } = await removeCost(uid, "credit_card"); setBusy(false); if (error) return setErr("Could not stop it."); router.push("/personal/fixed"); };
  const cardEntries = entries.filter((e) => e.kind === "card");

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-3 p-4 pb-28 md:p-8`}>
      <Back href="/personal/fixed" text="Fixed costs" />
      <Title title="Credit card" sub="How you pay it" />
      {(err || form.err || missing) && <Alert>{missing ? SETUP : err || form.err}</Alert>}
      <Seg value={mode} onChange={(v) => setMode(v as "monthly" | "statement")} options={[{ v: "monthly", t: "Same amount every month" }, { v: "statement", t: "I enter what I spent" }]} />
      {mode === "monthly" ? (
        <form onSubmit={(e) => { e.preventDefault(); save("monthly"); }} className="space-y-3" data-testid="card-monthly">
          <div className="space-y-4 rounded-2xl border bg-card p-4">
            <div><label htmlFor="cc-amount" className={label}>Amount deducted each month</label><Money id="cc-amount" value={amount} onChange={setAmount} currency={cur} onCurrency={setCur} /></div>
            <div><label htmlFor="cc-day" className={label}>Deducted on day</label><DaySelect id="cc-day" value={day} onChange={setDay} /></div>
          </div>
          <Note>One amount is added to your spending every month.</Note>
          <Button type="submit" className="h-12 w-full text-base" disabled={busy || !ready || missing} data-testid="card-save">Save</Button>
        </form>
      ) : (
        <div className="space-y-3" data-testid="card-statement">
          <form onSubmit={async (e) => { e.preventDefault(); if (uid && (!mine || mine.schedule !== "statement")) await save("statement"); await form.add(e); }} className="space-y-3 rounded-2xl border bg-card p-4">
            <b className="block text-[15px]">Add what you spent</b>
            <div><label htmlFor="ce-amount" className={label}>Amount on your statement</label><Money id="ce-amount" value={form.amount} onChange={form.setAmount} currency={form.cur} onCurrency={form.setCur} /></div>
            <div><label htmlFor="ce-date" className={label}>Date</label><input id="ce-date" type="date" value={form.date} onChange={(e) => form.setDate(e.target.value)} className={field} /></div>
            <Button type="submit" className="h-12 w-full text-base" disabled={form.busy || missing} data-testid="card-add">Add</Button>
          </form>
          <Card className="rounded-2xl p-4"><b className="mb-1 block text-[15px]">Earlier entries</b><EntryList rows={cardEntries} onDelete={form.del} /></Card>
          <Note>It counts in the month of the date you pick.</Note>
        </div>
      )}
      {mine && <Button type="button" variant="outline" className="h-12 w-full" disabled={busy} onClick={stop} data-testid="card-stop">Stop tracking my credit card</Button>}
    </div>
  );
}

/* ---------------- gambling limit ---------------- */

export function GamblingForm() {
  const { costs, entries, missing, ready, uid, reload } = useFixed();
  const mine = costs.find((c) => c.kind === "gambling");
  const [limit, setLimit] = useState(""), [cur, setCur] = useState<BudgetCurrency>("AWG");
  const [err, setErr] = useState<string | null>(null), [msg, setMsg] = useState<string | null>(null), [filled, setFilled] = useState(false), [busy, setBusy] = useState(false);
  const form = useEntryForm("gambling", uid, reload, cur);
  useEffect(() => { if (!ready || filled) return; setFilled(true); if (mine) { setLimit(String(mine.amount)); setCur(mine.currency); } }, [ready, filled, mine]);

  const month = monthStartOf(todayISO());
  const rows = entries.filter((e) => e.kind === "gambling");
  const thisMonth = rows.filter((e) => monthStartOf(e.on_date) === month);
  const cap: BudgetCurrency = mine?.currency ?? cur;
  const spent = round2(thisMonth.reduce((t, e) => t + (convert(e.amount, e.currency, cap) ?? 0), 0));
  const lim = mine && mine.amount > 0 ? mine.amount : null;
  const state = gamblingState(spent, lim);

  const saveLimit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setMsg(null);
    const n = toNum(limit);
    if (!(n > 0)) return setErr("Type the most you can afford each month.");
    if (!uid) return setErr("Sign in again to save.");
    setBusy(true);
    const { error } = await saveCost(uid, { kind: "gambling", schedule: "limit", amount: round2(n), amount2: null, label: null, currency: cur, day: null, due_month: null, due_month2: null, start_month: null, end_month: null });
    setBusy(false);
    if (error) return setErr(isMissing(error.message) ? SETUP : "Could not save. Check your connection.");
    setMsg("Limit saved."); await reload();
  };

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-3 p-4 pb-28 md:p-8`} data-testid="gambling">
      <Back href="/personal/fixed" text="Fixed costs" />
      <Title title="Gambling limit" sub="Stay in control of what you spend" />
      {(err || form.err || missing) && <Alert>{missing ? SETUP : err || form.err}</Alert>}
      {msg && <Alert variant="success">{msg}</Alert>}
      {lim && (
        <Card className={`rounded-2xl p-4 ${state === "over" ? "border-red-300" : ""}`} data-testid="gambling-status" data-state={state}>
          <div className="flex items-baseline justify-between text-[13px]"><b className="text-muted-foreground">This month</b><span className="text-muted-foreground">Limit {formatCurrency(lim, cap)}</span></div>
          <p className={`text-[30px] font-bold leading-tight tabular-nums ${state === "over" ? "text-red-700 dark:text-red-300" : ""}`}><AmountText amount={spent} currency={cap} /> <span className="text-sm font-semibold">spent</span></p>
          <div className="mt-1 h-3 overflow-hidden rounded-full bg-muted"><div className="h-full" style={{ width: `${Math.min(100, (spent / lim) * 100)}%`, background: state === "over" ? "#dc2626" : state === "near" ? "#d97706" : "#16a34a" }} /></div>
          {state === "over" && <p className="mt-2 rounded-lg bg-red-100 px-3 py-2 text-sm font-bold text-red-900 dark:bg-red-950 dark:text-red-100" data-testid="gambling-over">You are over your limit by {formatCurrency(round2(spent - lim), cap)}.</p>}
          {state === "near" && <p className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="gambling-near">You have used 80% of your limit.</p>}
          {state === "ok" && <p className="mt-2 text-sm text-muted-foreground">{formatCurrency(round2(lim - spent), cap)} left this month.</p>}
        </Card>
      )}
      <form onSubmit={saveLimit} className="space-y-3 rounded-2xl border bg-card p-4" data-testid="gambling-limit-form">
        <div><label htmlFor="gl-limit" className={label}>What you can afford each month</label><Money id="gl-limit" value={limit} onChange={setLimit} currency={cur} onCurrency={setCur} /></div>
        <Button type="submit" className="h-12 w-full text-base" disabled={busy || !ready || missing} data-testid="gambling-save-limit">Save limit</Button>
      </form>
      <form onSubmit={form.add} className="space-y-3 rounded-2xl border bg-card p-4" data-testid="gambling-add-form">
        <b className="block text-[15px]">Add what you spent</b>
        <div><label htmlFor="ge-amount" className={label}>Amount</label><Money id="ge-amount" value={form.amount} onChange={form.setAmount} currency={form.cur} onCurrency={form.setCur} /></div>
        <div><label htmlFor="ge-date" className={label}>Date</label><input id="ge-date" type="date" value={form.date} onChange={(e) => form.setDate(e.target.value)} className={field} /></div>
        <Button type="submit" className="h-12 w-full text-base" disabled={form.busy || missing} data-testid="gambling-add">Add</Button>
      </form>
      <Card className="rounded-2xl p-4"><b className="mb-1 block text-[15px]">This month</b><EntryList rows={thisMonth} onDelete={form.del} /></Card>
      <Note>You get a warning at <b>80%</b> and when you pass your limit. Only you see this. If gambling stops feeling like fun, talk to someone you trust.</Note>
    </div>
  );
}
