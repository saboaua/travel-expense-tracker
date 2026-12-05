"use client";

import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BackLink } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { earnings, num, pendingAmount, type IptvPayment } from "@/lib/iptv-money";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const awg = (v: number) => `AWG ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const name = (key: string) => (key.length === 4 ? key : `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`);

/** What you made selling IPTV subscriptions: paid by the client minus the provider fee, by month or year, with the pending payments apart. */
export function IptvEarnings() {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<IptvPayment[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [owner, setOwner] = useState<Record<string, string>>({});
  const [by, setBy] = useState<"month" | "year">("month");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const [pay, subs, cust] = await Promise.all([
        supabase.from("iptv_payments").select("id, client_id, period_start, period_end, price_awg, fee_usd, rate, status, paid_amount_awg, paid_on").limit(5000),
        supabase.from("iptv_clients").select("id, customer_id").limit(5000),
        supabase.from("iptv_customers").select("id, name").limit(5000),
      ]);
      if (pay.error) return setError(/does not exist|schema cache/i.test(pay.error.message) ? "Run supabase/migration_iptv_payments.sql in the Supabase SQL Editor to start tracking payments." : "Could not load the payments. Try again.");
      setRows(((pay.data ?? []) as unknown as Record<string, unknown>[]).map((x) => ({ ...x, price_awg: num(x.price_awg), fee_usd: num(x.fee_usd), rate: num(x.rate), paid_amount_awg: num(x.paid_amount_awg) }) as unknown as IptvPayment));
      const cname = new Map(((cust.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
      setOwner(Object.fromEntries(((subs.data ?? []) as { id: string; customer_id: string }[]).map((s) => [s.id, s.customer_id])));
      setNames(Object.fromEntries(((subs.data ?? []) as { id: string; customer_id: string }[]).map((s) => [s.id, cname.get(s.customer_id) ?? "Client"])));
    })().catch(() => setError("Could not load the payments. Try again."));
  }, [supabase]);

  const view = useMemo(() => earnings(rows ?? [], by), [rows, by]);
  const pending = useMemo(() => (rows ?? []).filter((p) => p.status === "pending").sort((a, b) => a.period_start.localeCompare(b.period_start)), [rows]);
  const unknown = (rows ?? []).filter((p) => p.status === "paid" && p.paid_amount_awg == null).length;

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-4 p-4 pb-28 md:p-8`}>
      <BackLink href="/admin/iptv">IPTV clients</BackLink>
      <h1 className="text-2xl font-bold tracking-tight md:text-3xl">IPTV earnings</h1>
      <p className="text-sm text-muted-foreground">What clients paid you minus the provider fee. A payment counts on the day it was paid.</p>
      {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm" data-testid="earn-error">{error}</p>}
      {!rows && !error && <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>}
      {rows && (
        <>
          <div role="group" aria-label="Group by" className="flex gap-1 rounded-xl bg-muted p-1">
            {(["month", "year"] as const).map((k) => <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} data-testid={`earn-${k}`} className={cn("min-h-11 flex-1 rounded-lg text-sm", by === k ? "bg-background font-semibold shadow-sm" : "text-muted-foreground")}>{k === "month" ? "Month" : "Year"}</button>)}
          </div>
          <Card className="space-y-1 p-4" data-testid="earn-total">
            <p className="text-sm text-muted-foreground">Profit, all time</p>
            <p className="text-3xl font-bold" data-testid="earn-profit">{awg(view.total.profit)}</p>
            <p className="text-sm text-muted-foreground">Collected {awg(view.total.collected)} · provider fees {awg(view.total.fees)}</p>
          </Card>
          {view.rows.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="earn-empty">Nothing paid with amounts yet. Add the price, fee and amount paid on a subscription.</p> : (
            <ul className="space-y-2" data-testid="earn-rows">
              {view.rows.map((r) => (
                <li key={r.key} className="rounded-xl border bg-card p-3" data-testid="earn-row">
                  <div className="flex items-center justify-between"><b>{name(r.key)}</b><b data-testid="earn-row-profit">{awg(r.profit)}</b></div>
                  <p className="text-sm text-muted-foreground">Collected {awg(r.collected)} · fees {awg(r.fees)} · {r.count} payment{r.count === 1 ? "" : "s"}</p>
                </li>
              ))}
            </ul>
          )}
          {pending.length > 0 && (
            <>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Still pending · {awg(view.pendingAmount)}</h2>
              <Card className="divide-y px-4" data-testid="earn-pending">
                {pending.map((p) => (
                  <Link key={p.id} href={`/admin/iptv/${owner[p.client_id] ?? ""}/sub/${p.client_id}`} className="flex min-h-14 items-center justify-between gap-3 py-3 text-sm" data-testid="earn-pending-row">
                    <span className="min-w-0"><span className="block truncate font-semibold">{names[p.client_id] ?? "Client"}</span><span className="block text-muted-foreground">{p.period_start} to {p.period_end}</span></span>
                    <span className="shrink-0 font-semibold text-amber-700 dark:text-amber-300">{p.price_awg != null ? awg(pendingAmount(p)) : "Pending"}</span>
                  </Link>
                ))}
              </Card>
            </>
          )}
          {unknown > 0 && <p className="text-xs text-muted-foreground" data-testid="earn-unknown">{unknown} earlier paid period{unknown === 1 ? " has" : "s have"} no amounts and {unknown === 1 ? "is" : "are"} left out. Your next renewals will have the details.</p>}
        </>
      )}
    </div>
  );
}
