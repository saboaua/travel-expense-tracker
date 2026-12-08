"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Bell, CalendarDays, Check, Receipt, Wallet } from "lucide-react";
import { PageShell } from "@/components/layout/PageShell";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { IconTile } from "@/components/ui/icon-tile";
import { SetupCard } from "@/components/ui/setup-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/use-cached-query";
import { householdError, useHousehold } from "@/lib/use-household";
import { allocate, FOLLOW_UPS, isFollowUp, ledgerMonths, monthLine, monthName, myTotals, openMonths, readLedger, STATUS_LABEL, type FollowUp, type LedgerMonth, type MonthStatus } from "@/lib/personal/shared-costs";
import { parseAmount } from "@/lib/personal/quick-spend";
import { formatCurrency, todayISO } from "@/lib/utils";

const CHIP: Record<MonthStatus, string> = {
  in_progress: "bg-muted text-muted-foreground",
  waiting: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
  part: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-100",
  received: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
};
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" });

async function tell(type: "sent" | "received" | "remind", month: string, to?: string) {
  try { await fetch("/api/household/shared-cost", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, month, to }) }); } catch { /* the message is a courtesy; the record is saved */ }
}

/** Shared costs: each closed month with what is still to be received or sent, payments received, and the reminder settings. */
export function SharedCosts() {
  const hhQ = useHousehold();
  const st = hhQ.data;
  const me = st?.me ?? "";
  const lq = useCachedQuery(( u) => `${u}:household:ledger`, async (sb) => {
    const r = await sb.rpc("household_ledger", { p_months: 12 });
    return { data: r.error ? null : readLedger(r.data), error: null };
  }, []);
  const pq = useCachedQuery((u) => `${u}:household:costprefs`, async (sb) => {
    const r = await sb.from("household_cost_prefs").select("add_to_reminders, follow_up").maybeSingle();
    const d = r.data as { add_to_reminders: boolean; follow_up: string } | null;
    return { data: { add: d?.add_to_reminders !== false, follow: isFollowUp(d?.follow_up) ? (d!.follow_up as FollowUp) : ("weekly" as FollowUp) }, error: null };
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayISO());
  const [pnote, setPnote] = useState("");
  const [from, setFrom] = useState("");

  const today = todayISO();
  const months = useMemo(() => (lq.data ? ledgerMonths(lq.data, today) : []), [lq.data, today]);
  const names = useMemo(() => Object.fromEntries((st?.members ?? []).map((m) => [m.user_id, m.name])), [st]);
  const open = useMemo(() => openMonths(months), [months]);
  const totals = useMemo(() => myTotals(months, me), [months, me]);
  const toReceive = Object.entries(totals).filter(([, v]) => v > 0.005);
  const toSend = Object.entries(totals).filter(([, v]) => v < -0.005);
  const fmt = (n: number, c: string) => formatCurrency(n, c);
  const prefs = pq.data ?? { add: true, follow: "weekly" as FollowUp };

  // people who have a share to send to me, per the open months
  const senders = useMemo(() => {
    const set = new Set<string>();
    for (const m of open) for (const [u, v] of Object.entries(m.remaining)) if (u !== me && v < -0.005) set.add(u);
    return [...set];
  }, [open, me]);
  const payer = from || senders[0] || "";
  const currencies = [...new Set(open.filter((m) => (m.remaining[payer] ?? 0) < -0.005).map((m) => m.currency))];
  const [cur, setCur] = useState("");
  const useCur = currencies.includes(cur) ? cur : currencies[0] ?? "";
  const due = open.filter((m) => m.currency === useCur && (m.remaining[payer] ?? 0) < -0.005).map((m) => ({ month: m.month, currency: m.currency, due: -(m.remaining[payer] ?? 0) }));
  const dueTotal = due.reduce((a, d) => a + d.due, 0);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, done?: () => void | Promise<void>) {
    setBusy(true); setError(null); setNote(null);
    const r = await fn();
    setBusy(false);
    if (r.error) return setError(/function|schema cache|does not exist/i.test(r.error.message) ? "Shared costs is not set up yet. Run supabase/migration_shared_costs.sql in the Supabase SQL Editor, then reload this page." : householdError(r.error.message));
    await done?.();
    await lq.reload();
  }

  async function savePayment(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseAmount(amount);
    if (amt == null || amt <= 0) return setError("Enter the amount you received.");
    if (!payer) return setError("Pick who sent it.");
    const parts = allocate(amt, due);
    if (!parts.length) return setError("There is nothing open for that person.");
    setBusy(true); setError(null);
    const sb = createClient();
    for (const p of parts) {
      const r = await sb.rpc("household_record_payment", { p_from: payer, p_month: p.month, p_currency: p.currency, p_amount: p.amount, p_paid_on: paidOn, p_note: pnote.trim() || null });
      if (r.error) { setBusy(false); await lq.reload(); return setError(householdError(r.error.message)); }
    }
    setBusy(false); setPaying(false); setAmount(""); setPnote("");
    await tell("received", parts[parts.length - 1].month, payer);
    setNote("Saved. Thank you note sent.");
    await lq.reload();
  }

  const savePrefs = async (next: { add: boolean; follow: FollowUp }) => {
    const { data: { session } } = await createClient().auth.getSession();
    if (!session) return;
    await run(() => createClient().from("household_cost_prefs").upsert({ user_id: session.user.id, add_to_reminders: next.add, follow_up: next.follow, updated_at: new Date().toISOString() }), () => pq.reload());
  };

  const actions = (m: LedgerMonth) => {
    const mine = m.remaining[me] ?? 0;
    const marked = m.sent.includes(me);
    if (m.status === "in_progress" || m.status === "received") return null;
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        {mine > 0.005 && (
          <Button variant="outline" className="h-11" disabled={busy} data-testid="shared-remind" onClick={() => run(async () => ({ error: null }), () => tell("remind", m.month).then(() => setNote("Friendly reminder sent.")))}>Send a friendly reminder</Button>
        )}
        {mine < -0.005 && (
          <Button variant={marked ? "outline" : "default"} className="h-11" disabled={busy} data-testid="shared-sent" onClick={() => run(() => createClient().rpc("household_mark_sent", { p_month: m.month, p_currency: m.currency, p_on: !marked }), () => (marked ? undefined : tell("sent", m.month)))}>
            {marked ? <><Check className="mr-1 h-4 w-4" aria-hidden="true" />Sent · undo</> : "Mark as sent"}
          </Button>
        )}
      </div>
    );
  };

  return (
    <PageShell size="form" className="space-y-4">
      <BackLink href="/personal/household">Household</BackLink>
      <PageHeader plain icon={<IconTile tone="sharing" className="h-11 w-11"><Receipt className="h-[22px] w-[22px]" /></IconTile>} title="Shared costs" description="Groceries and the loan you split, month by month." />
      {error && <p className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" role="alert" data-testid="shared-error">{error}</p>}
      {note && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" role="status" data-testid="shared-note">{note}</p>}
      {!st || lq.loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : !st.household || !lq.data ? (
        <p className="text-sm" data-testid="shared-none">You are not in a household yet. <Link href="/personal/household" className="font-semibold text-primary underline">Open Household</Link> to start one.</p>
      ) : (
        <>
          <SetupCard icon={Receipt} title="Balance" help="What is waiting between you" bodyClassName="p-4" data-testid="shared-summary">
            {toReceive.length === 0 && toSend.length === 0 ? <p className="text-sm font-semibold" data-testid="shared-even">All even. Nothing is waiting.</p> : (
              <>
                {toReceive.map(([c, v]) => <div key={c}><p className="text-[13px] text-muted-foreground">To receive from {senders.length === 1 ? names[senders[0]] ?? "your partner" : "the others"}</p><p className="text-2xl font-semibold" data-testid="shared-receive">{fmt(v, c)}</p></div>)}
                {toSend.map(([c, v]) => <div key={c}><p className="text-[13px] text-muted-foreground">Your share to send</p><p className="text-2xl font-semibold" data-testid="shared-send">{fmt(-v, c)}</p></div>)}
                <p className="mt-1 text-xs text-muted-foreground">{open.length} closed month{open.length === 1 ? " is" : "s are"} waiting.</p>
              </>
            )}
            {senders.length > 0 && !paying && <Button className="mt-3 h-11 w-full" onClick={() => { setPaying(true); setAmount(String(Math.round(dueTotal * 100) / 100)); }} data-testid="shared-receive-btn">Payment received</Button>}
          </SetupCard>

          {paying && (
            <form onSubmit={savePayment} data-testid="shared-form"><SetupCard icon={Wallet} title="Payment received" help="Record what came in" bodyClassName="space-y-3 p-4">
              {senders.length > 1 && <div><label htmlFor="sc-from" className="mb-1 block text-xs text-muted-foreground">From</label><Select id="sc-from" value={payer} onChange={(e) => setFrom(e.target.value)}>{senders.map((u) => <option key={u} value={u}>{names[u] ?? "Member"}</option>)}</Select></div>}
              {currencies.length > 1 && <div><label htmlFor="sc-cur" className="mb-1 block text-xs text-muted-foreground">Currency</label><Select id="sc-cur" value={useCur} onChange={(e) => setCur(e.target.value)}>{currencies.map((c) => <option key={c} value={c}>{c}</option>)}</Select></div>}
              <div><label htmlFor="sc-amount" className="mb-1 block text-xs text-muted-foreground">Amount ({useCur})</label><Input id="sc-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-12 text-base" /></div>
              <div><label htmlFor="sc-date" className="mb-1 block text-xs text-muted-foreground">Date received</label><Input id="sc-date" type="date" value={paidOn} max={todayISO()} onChange={(e) => setPaidOn(e.target.value)} className="h-12" /></div>
              <div><label htmlFor="sc-note" className="mb-1 block text-xs text-muted-foreground">Note (optional)</label><Input id="sc-note" value={pnote} onChange={(e) => setPnote(e.target.value)} maxLength={200} placeholder="Transfer from the bank" className="h-12" /></div>
              <p className="text-xs text-muted-foreground">It fills the oldest open month first. Less than the full amount shows the month as partly received.</p>
              <div className="flex gap-2"><Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="shared-save">Save payment</Button><Button type="button" variant="outline" className="h-11" onClick={() => setPaying(false)}>Cancel</Button></div>
            </SetupCard></form>
          )}

          <SetupCard icon={CalendarDays} title="Month by month" help="Closed months and what is left" bodyClassName="p-3">
          {months.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground" data-testid="shared-empty">Nothing to share yet. Turn on Share the cost in Household spending, or add a partner share to your mortgage or loan.</p>
          ) : (
            <ul className="space-y-2" data-testid="shared-months">
              {months.map((m) => (
                <li key={`${m.month}-${m.currency}`} className="rounded-xl border bg-background p-3" data-testid="shared-month">
                  <div className="flex items-center justify-between gap-2"><b className="text-[15px]">{monthName(m.month)} {m.month.slice(0, 4)}</b><span className={`rounded-full px-2 py-0.5 text-[11.5px] font-bold ${CHIP[m.status]}`} data-testid="shared-status">{STATUS_LABEL[m.status]}</span></div>
                  <p className="mt-1 text-sm text-muted-foreground">{monthLine(m, me, names, (n) => fmt(n, m.currency))}</p>
                  {m.status === "part" && <p className="text-xs text-muted-foreground">Received {fmt(m.received, m.currency)} · left {fmt(m.left, m.currency)}</p>}
                  {m.sent.filter((u) => u !== me).map((u) => <p key={u} className="text-xs text-muted-foreground" data-testid="shared-marked">{names[u] ?? "Your partner"} marked it as sent.</p>)}
                  {m.payments.map((p) => (
                    <p key={p.id} className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground" data-testid="shared-payment">
                      <span>{day(p.paid_on)} · {fmt(p.amount, p.currency)} {p.to_user === me ? "received" : "sent"}{p.note ? ` · ${p.note}` : ""}</span>
                      {p.to_user === me && <Button variant="ghost" type="button" className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto min-h-11 px-2 font-semibold text-primary" disabled={busy} onClick={() => run(() => createClient().rpc("household_void_payment", { p_id: p.id }))} data-testid="shared-undo">Undo</Button>}
                    </p>
                  ))}
                  {actions(m)}
                </li>
              ))}
            </ul>
          )}
          </SetupCard>

          <SetupCard icon={Bell} title="Reminders for my share" help="Follow-ups until it is received" bodyClassName="p-4" data-testid="shared-prefs">
            <div className="flex min-h-12 items-center justify-between gap-3"><span className="text-sm">Add to my Reminders list</span><Switch checked={prefs.add} onChange={(v) => savePrefs({ ...prefs, add: v })} label="Add to my Reminders list" disabled={busy} testId="shared-add-switch" /></div>
            <label htmlFor="sc-follow" className="mt-1 block text-xs text-muted-foreground">Friendly follow-up while a share is still to be sent</label>
            <Select id="sc-follow" value={prefs.follow} onChange={(e) => savePrefs({ ...prefs, follow: e.target.value as FollowUp })} data-testid="shared-follow">{FOLLOW_UPS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</Select>
            <p className="mt-2 text-xs text-muted-foreground">One reminder is added on the 1st when a month closes. It is checked off when your share is received. Phone alerts follow your Payment reminders setting in Profile.</p>
          </SetupCard>
        </>
      )}
    </PageShell>
  );
}
