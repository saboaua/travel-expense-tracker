"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageShell } from "@/components/layout/PageShell";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/personal/HouseholdMark";
import { both, monthLabel, other, pick, useCardCurrency } from "@/components/personal/CreditCardCard";
import { createClient } from "@/lib/supabase/client";
import { useCreditCard } from "@/lib/personal/use-credit-card";
import { KIND_LABEL, nextAutoPayment, validateAuto, validatePayment, type CardCurrency } from "@/lib/personal/credit-card";
import { formatCurrency, todayISO } from "@/lib/utils";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" });
const SETUP = "Credit card tracking is not set up yet. Run supabase/migration_credit_card.sql in the Supabase SQL Editor, then reload this page.";

/** The credit card: what is charged each month, what you paid to clear it, the bank's automatic payment, and the rate used for USD and AWG. */
export function CreditCardPage() {
  const cc = useCreditCard();
  const [lead, setLead] = useCardCurrency();
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState("");
  const [cur, setCur] = useState<CardCurrency>("AWG");
  const [paidOn, setPaidOn] = useState(todayISO());
  const [note, setNote] = useState("");
  const [autoOpen, setAutoOpen] = useState(false);
  const [aAmount, setAAmount] = useState("");
  const [aCur, setACur] = useState<CardCurrency>("AWG");
  const [aDay, setADay] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note2, setNote2] = useState<string | null>(null);

  const fail = (m: string) => setError(/does not exist|schema cache|relation/i.test(m) ? SETUP : "Could not save. Try again.");
  const uid = async () => (await createClient().auth.getSession()).data.session?.user.id ?? null;

  async function savePayment(e: React.FormEvent) {
    e.preventDefault();
    const v = validatePayment({ amount, currency: cur, paidOn, note }, todayISO());
    if (!v.ok) return setError(v.error);
    const u = await uid(); if (!u) return;
    setBusy(true); setError(null);
    const r = await createClient().from("credit_card_payments").insert({ user_id: u, ...v.value });
    setBusy(false);
    if (r.error) return fail(r.error.message);
    setPaying(false); setAmount(""); setNote(""); setNote2("Payment saved.");
    await cc.reload();
  }
  async function removePayment(id: string) {
    setBusy(true); setError(null);
    const r = await createClient().from("credit_card_payments").delete().eq("id", id);
    setBusy(false);
    if (r.error) return fail(r.error.message);
    await cc.reload();
  }
  async function saveSettings(patch: Record<string, unknown>) {
    const u = await uid(); if (!u) return false;
    setBusy(true); setError(null);
    const r = await createClient().from("credit_card_settings").upsert({ user_id: u, ...patch, updated_at: new Date().toISOString() });
    setBusy(false);
    if (r.error) { fail(r.error.message); return false; }
    await cc.reload();
    return true;
  }
  async function saveAuto(e: React.FormEvent) {
    e.preventDefault();
    const v = validateAuto(aAmount, aCur, aDay);
    if (!v.ok) return setError(v.error);
    if (await saveSettings({ ...v.value, tracking_from: cc.view.from })) { setAutoOpen(false); setNote2(v.value.auto_day ? "The bank payment is set." : "The automatic payment is off."); }
  }

  const s = cc.settings;
  const next = nextAutoPayment(s, cc.today);
  const m0 = cc.view.months[0];
  const sorted = cc.view.months;
  return (
    <PageShell size="form" className="space-y-4">
      <Link href="/personal/fixed" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Fixed costs</Link>
      <PageHeader title="Credit card" description="What is charged to the card, and what you pay to clear it." />
      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" data-testid="cc-error">{error}</p>}
      {note2 && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" data-testid="cc-note">{note2}</p>}
      {cc.setup && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-testid="cc-setup">{SETUP}</p>}
      {cc.loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : (
        <>
          <div className="rounded-2xl bg-muted p-4">
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-[13px] text-muted-foreground">Still on the card</p><p className="text-2xl font-semibold" data-testid="cc-page-balance">{formatCurrency(pick(cc.view.balance, lead), lead)}</p><p className="text-sm text-muted-foreground" data-testid="cc-page-balance-other">{formatCurrency(pick(cc.view.balance, other(lead)), other(lead))}</p></div>
              <div role="group" aria-label="Show amounts in" className="flex gap-1 rounded-xl bg-background p-1">
                {(["AWG", "USD"] as const).map((c) => <button key={c} type="button" aria-pressed={lead === c} onClick={() => setLead(c)} data-testid={`cc-lead-${c}`} className={`min-h-11 rounded-lg px-3 text-sm ${lead === c ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground"}`}>{c}</button>)}
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground" data-testid="cc-rate">1 USD = {cc.rate} AWG. An admin can change the rate under Currencies.</p>
            {next && <p className="mt-1 text-xs text-muted-foreground" data-testid="cc-page-next">Next bank payment {day(next.date)} · {formatCurrency(next.amount, next.currency)}</p>}
            {!paying && <Button className="mt-3 h-11 w-full" onClick={() => { setPaying(true); setAmount(cc.view.balance.awg > 0 ? String(cc.view.balance.awg) : ""); setCur("AWG"); setNote2(null); }} data-testid="cc-pay-btn">Record a payment</Button>}
          </div>

          {paying && (
            <form onSubmit={savePayment} className="space-y-3 rounded-2xl border bg-card p-4" data-testid="cc-pay-form">
              <b className="block text-[15px]">Paid to the card</b>
              <div className="grid grid-cols-[1fr_96px] gap-2">
                <div><label htmlFor="cc-amount" className="mb-1 block text-xs text-muted-foreground">Amount</label><Input id="cc-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-12 text-base" /></div>
                <div><label htmlFor="cc-cur" className="mb-1 block text-xs text-muted-foreground">Currency</label><Select id="cc-cur" value={cur} onChange={(e) => setCur(e.target.value as CardCurrency)}><option value="AWG">AWG</option><option value="USD">USD</option></Select></div>
              </div>
              <div><label htmlFor="cc-date" className="mb-1 block text-xs text-muted-foreground">Date</label><Input id="cc-date" type="date" value={paidOn} max={todayISO()} onChange={(e) => setPaidOn(e.target.value)} className="h-12" /></div>
              <div><label htmlFor="cc-note-i" className="mb-1 block text-xs text-muted-foreground">Note (optional)</label><Input id="cc-note-i" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className="h-12" /></div>
              <p className="text-xs text-muted-foreground">A payment clears what is on the card. It is not counted as spending again: each purchase already counted when it was charged.</p>
              <div className="flex gap-2"><Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="cc-pay-save">Save payment</Button><Button type="button" variant="outline" className="h-11" onClick={() => setPaying(false)}>Cancel</Button></div>
            </form>
          )}

          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Month by month</h2>
          {sorted.every((m) => m.charges.length === 0) ? (
            <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground" data-testid="cc-empty">Nothing charged to the card yet. Mark a purchase, receipt or subscription as paid with Credit card and it shows here.</p>
          ) : (
            <ul className="space-y-2" data-testid="cc-months">
              {sorted.filter((m) => m.charges.length > 0 || m === m0).map((m) => (
                <li key={m.month} className="rounded-2xl border bg-card p-3" data-testid="cc-month">
                  <button type="button" className="flex min-h-11 w-full items-center justify-between gap-2 text-left" aria-expanded={open === m.month} onClick={() => setOpen(open === m.month ? null : m.month)}>
                    <span><b className="block text-[15px]">{monthLabel(m.month)}</b><span className="block text-sm text-muted-foreground">Charged {both(m.charged, lead)}</span></span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${m.status === "open" ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100" : "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200"}`} data-testid="cc-month-status">{m.status === "open" ? "Open" : "Cleared"}</span>
                  </button>
                  {m.charged.awg > 0 && <p className="text-xs text-muted-foreground">Paid {formatCurrency(pick(m.covered, lead), lead)}{m.status === "open" ? ` · left ${formatCurrency(pick(m.left, lead), lead)}` : ""}</p>}
                  {open === m.month && (
                    <ul className="mt-2 divide-y text-sm" data-testid="cc-charges">
                      {m.charges.map((c) => <li key={c.id} className="flex items-center justify-between gap-2 py-2"><span className="min-w-0"><span className="block truncate">{c.label}</span><span className="block text-xs text-muted-foreground">{day(c.date)} · {KIND_LABEL[c.kind]}</span></span><span className="shrink-0">{formatCurrency(c.amount, c.currency)}</span></li>)}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}

          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Paid to the card</h2>
          <div className="rounded-2xl border bg-card px-4" data-testid="cc-payments">
            {cc.view.payments.length === 0 ? <p className="py-3 text-sm text-muted-foreground">No payments yet.</p> : (
              <ul className="divide-y">
                {cc.view.payments.map((p) => (
                  <li key={p.id} className="flex min-h-12 items-center justify-between gap-2 py-2 text-sm" data-testid="cc-payment">
                    <span className="min-w-0"><span className="block">{day(p.paid_on)} · {formatCurrency(p.amount, p.currency)}</span><span className="block truncate text-xs text-muted-foreground">{p.source === "auto" ? "Bank paid automatically" : p.note ?? "Recorded by you"}</span></span>
                    <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" disabled={busy} onClick={() => void removePayment(p.id)} data-testid="cc-payment-remove">Remove</button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <section className="rounded-2xl border bg-card p-4" data-testid="cc-auto">
            <div className="flex items-center justify-between gap-3">
              <div><b className="block text-[15px]">Bank pays it automatically</b><span className="text-xs text-muted-foreground">{s.auto_day ? `${formatCurrency(s.auto_amount ?? 0, s.auto_currency ?? "AWG")} on day ${s.auto_day} of each month` : "Recorded on its day, by itself."}</span></div>
              {!autoOpen && <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" data-testid="cc-auto-edit" onClick={() => { setAutoOpen(true); setAAmount(s.auto_amount ? String(s.auto_amount) : ""); setACur(s.auto_currency ?? "AWG"); setADay(s.auto_day ? String(s.auto_day) : ""); setNote2(null); }}>{s.auto_day ? "Change" : "Set up"}</button>}
            </div>
            {autoOpen && (
              <form onSubmit={saveAuto} className="mt-3 space-y-3">
                <div className="grid grid-cols-[1fr_96px] gap-2">
                  <div><label htmlFor="cc-aamount" className="mb-1 block text-xs text-muted-foreground">Amount</label><Input id="cc-aamount" inputMode="decimal" value={aAmount} onChange={(e) => setAAmount(e.target.value)} className="h-12 text-base" /></div>
                  <div><label htmlFor="cc-acur" className="mb-1 block text-xs text-muted-foreground">Currency</label><Select id="cc-acur" value={aCur} onChange={(e) => setACur(e.target.value as CardCurrency)}><option value="AWG">AWG</option><option value="USD">USD</option></Select></div>
                </div>
                <div><label htmlFor="cc-aday" className="mb-1 block text-xs text-muted-foreground">Day of the month (short months use the last day)</label><Input id="cc-aday" inputMode="numeric" value={aDay} onChange={(e) => setADay(e.target.value)} className="h-12" /></div>
                <p className="text-xs text-muted-foreground">Leave both empty to turn it off.</p>
                <div className="flex gap-2"><Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="cc-auto-save">Save</Button><Button type="button" variant="outline" className="h-11" onClick={() => setAutoOpen(false)}>Cancel</Button></div>
              </form>
            )}
          </section>

          <section className="rounded-2xl border bg-card p-4">
            <div className="flex min-h-12 items-center justify-between gap-3"><span className="text-sm"><b className="block">Count IPTV provider fees</b><span className="text-xs text-muted-foreground">The USD fee for each IPTV period is charged to the card.</span></span><Switch on={s.include_iptv} onChange={(v) => void saveSettings({ include_iptv: v, tracking_from: cc.view.from })} label="Count IPTV provider fees" disabled={busy} testId="cc-iptv-switch" /></div>
            <p className="mt-3 text-xs text-muted-foreground">Tracking since {monthLabel(cc.view.from)}. Only purchases, receipts and subscriptions marked as paid with Credit card are on the card; they already count as spending.</p>
          </section>
        </>
      )}
    </PageShell>
  );
}
