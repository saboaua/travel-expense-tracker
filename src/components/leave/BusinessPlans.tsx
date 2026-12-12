"use client";

import { useCallback, useEffect, useState } from "react";
import { Banknote, Check, Clock, Copy, Crown, Landmark, ListChecks } from "lucide-react";
import { BitcoinPay } from "@/components/pro/BitcoinPay";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Back, Title } from "@/components/personal/FixedCosts";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SetupCard } from "@/components/ui/setup-card";
import { Tabs } from "@/components/ui/tabs";
import { Money } from "@/components/ui/money";
import { Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { withColumnFallback } from "@/lib/columns";
import { PAYMENT_BASE_COLS, PAYMENT_BASE_SETTINGS_COLS, PAYMENT_COLS, PAYMENT_SETTINGS_COLS, userReference, type PayPeriod, type PaymentSettings, type PlanPayment } from "@/lib/payments";
import { BUSINESS_PLAN_COLS, businessesText, onSale, placesText, planMonthsFree, planPeriods, planPrice, type BusinessPlan } from "@/lib/leave/business-plans";
import { useMyBusinessPlan } from "@/lib/leave/use-leave";
import { PLAN_FEATURES } from "@/lib/plan-tiers";
import { cn, formatDate } from "@/lib/utils";

const pick = "h-auto flex-1 flex-col items-stretch justify-start whitespace-normal rounded-2xl border-2 p-3 text-left font-normal md:h-auto";
const FEATURES = ["More than one business", "Excel and PDF export", "AI receipt scans", "Self-approve and mixed approval", "Full audit log", ...PLAN_FEATURES.filter((f) => f.tier === "business" && (f.id === "schedule_tools" || f.id.startsWith("jobs_"))).map((f) => f.label)];

/** Pick a Business Pro plan and pay for it the same way as Pro: bank transfer with a reference, or Bitcoin. The admin confirms when the money is in. */
export function BusinessPlans() {
  const mine = useMyBusinessPlan();
  const [state, setState] = useState<"loading" | "ready" | "setup">("loading");
  const [plans, setPlans] = useState<BusinessPlan[]>([]);
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [uid, setUid] = useState("");
  const [pending, setPending] = useState<PlanPayment | null>(null);
  const [rejected, setRejected] = useState(false);
  const [planId, setPlanId] = useState("");
  const [period, setPeriod] = useState<PayPeriod>("yearly");
  const [btc, setBtc] = useState<{ available: boolean; confirmations: number }>({ available: false, confirmations: 0 });
  const [tab, setTab] = useState<"bank" | "bitcoin">("bank");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      const id = session?.user.id;
      if (!id) return setState("setup");
      setUid(id);
      const [cfg, pays, list] = await Promise.all([
        withColumnFallback((cols) => supabase.from("payment_settings").select(cols).eq("id", 1).maybeSingle(), PAYMENT_SETTINGS_COLS, PAYMENT_BASE_SETTINGS_COLS),
        withColumnFallback((cols) => supabase.from("plan_payments").select(cols).eq("user_id", id).eq("kind", "business").neq("status", "expired").order("created_at", { ascending: false }).limit(5), PAYMENT_COLS, PAYMENT_BASE_COLS),
        supabase.from("leave_business_plans").select(BUSINESS_PLAN_COLS).eq("active", true).order("sort").order("monthly_price"),
      ]);
      if (list.error) return setState("setup");
      if (cfg.data) { const s = cfg.data as unknown as PaymentSettings; setSettings({ ...s, monthly_price: Number(s.monthly_price), yearly_price: Number(s.yearly_price), accounts: Array.isArray(s.accounts) ? s.accounts : [] }); }
      const rows = (pays.data ?? []) as unknown as PlanPayment[];
      setPending(rows.find((r) => r.status === "pending") ?? null);
      setRejected(rows[0]?.status === "rejected");
      setPlans(((list.data ?? []) as unknown as BusinessPlan[]).map((p) => ({ ...p, monthly_price: Number(p.monthly_price), yearly_price: Number(p.yearly_price) })).filter(onSale));
      try { const r = await fetch("/api/pro/bitcoin"); const j = r.ok ? await r.json() : null; setBtc({ available: !!j?.available, confirmations: Number(j?.confirmations) || 0 }); } catch { setBtc({ available: false, confirmations: 0 }); }
      setState("ready");
    } catch { setState("setup"); }
  }, []);
  useEffect(() => { load(); }, [load]);
  // While a payment is being checked, look again now and then so the page notices when it is decided
  useEffect(() => { if (!pending) return; const t = setInterval(() => { load(); mine.reload(); }, 30000); return () => clearInterval(t); }, [pending, load, mine]);

  const plan = plans.find((p) => p.id === (pending?.business_plan_id ?? planId)) ?? plans.find((p) => p.id === planId) ?? plans[0];
  const periods = plan ? planPeriods(plan) : [];
  const wanted = periods.includes(period) ? period : periods[0];
  useEffect(() => { if (wanted && wanted !== period) setPeriod(wanted); }, [wanted, period]);
  const currency = settings?.currency ?? "AWG";
  const bankReady = !!settings && settings.accounts.length > 0;
  const btcOpen = pending?.method === "bitcoin";
  const btcReady = btc.available;
  const showBtc = btcOpen || (tab === "bitcoin" && btcReady) || (!bankReady && btcReady);
  const reference = uid ? userReference(uid, "business") : "";
  const copy = async () => { try { await navigator.clipboard.writeText(reference); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the code is on screen to copy by hand */ } };

  const iPaid = async () => {
    if (!plan || !wanted) return;
    setBusy(true); setError(null);
    const res = await fetch("/api/leave/plans/pay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planId: plan.id, period: wanted }) });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(json.error || "Could not send. Check your connection and try again.");
    load();
  };

  const ready = plans.length > 0 && (bankReady || btcReady || btcOpen);
  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-4 p-4 pb-28 md:p-8`}>
      <Back href="/business/leave" text="Your businesses" />
      <Title title="Business Pro plans" sub={btc.available ? "Pay by bank transfer or Bitcoin" : "Pay by bank transfer from your bank app"} icon={Crown} tone="badges" />
      {state === "loading" && <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>}
      {state === "setup" && <Msg error="Business Pro plans are not set up yet. Ask your admin." testId="bp-setup" />}
      {state === "ready" && (
        <>
          {mine.plan.running && <Card><CardContent className="flex items-center gap-3 py-4" data-testid="bp-active"><Crown className="h-6 w-6 text-yellow-600" aria-hidden="true" /><div className="text-sm"><b className="block">You have Business Pro: {mine.plan.plan_name}</b><span className="text-muted-foreground">Up to {businessesText(mine.plan.cap)}{mine.plan.ends_on ? `, until ${formatDate(mine.plan.ends_on)}` : ""}. Paying again adds time.</span></div></CardContent></Card>}
          {!mine.plan.running && mine.plan.locked.length > 0 && <Msg error={`Your plan ended. ${mine.plan.locked.length} business${mine.plan.locked.length === 1 ? " is" : "es are"} read only until you renew.`} testId="bp-ended" />}
          {rejected && !pending && <Msg error="Your last payment could not be matched. Check the amount and the reference, then try again or tell your admin." testId="bp-rejected" />}
          {plans.length === 0 && <SetupCard icon={Crown} title="Business Pro plans" help="Nothing to buy yet"><p className="text-sm" data-testid="bp-none">No Business Pro plan is on sale yet. Ask your admin.</p></SetupCard>}
          {plans.length > 0 && !ready && <Msg error="Payment details are not set up yet. Ask your admin." testId="bp-not-ready" />}

          {ready && pending && !btcOpen && (
            <>
              <SetupCard icon={Clock} title="We are checking your payment" help={<>{plan?.name} · {pending.period === "yearly" ? "Yearly" : "Monthly"} · <Money amount={Number(pending.amount)} currency={pending.currency} /></>} data-testid="bp-pending">
                <p className="text-sm leading-relaxed text-muted-foreground">Usually within a day. Your plan turns on once your admin sees the money.</p>
              </SetupCard>
              <p className="text-center text-sm text-muted-foreground">Paid the wrong amount or no reference? Tell your admin and give them this reference: <b>{pending.reference}</b></p>
            </>
          )}
          {ready && btcOpen && plan && <BitcoinPay period={pending!.period} pending={pending} confirmations={btc.confirmations} onChanged={() => { load(); mine.reload(); }} planId={plan.id} product="Business Pro" />}

          {ready && !pending && plan && (
            <>
              <SetupCard icon={Crown} title="Choose a plan" help="More businesses and more people in each">
              <div className="space-y-2" role="radiogroup" aria-label="Plan">
                {plans.map((p) => (
                  <Button key={p.id} type="button" variant="ghost" role="radio" aria-checked={plan.id === p.id} onClick={() => setPlanId(p.id)} data-testid="bp-plan" className={cn("h-auto w-full flex-col items-stretch justify-start whitespace-normal rounded-2xl border-2 p-4 text-left font-normal md:h-auto", plan.id === p.id ? "border-primary bg-primary/5 hover:bg-primary/5" : "bg-card")}>
                    <span className="flex items-center justify-between gap-2"><span className="text-[15px] font-extrabold">{p.name}</span>{plan.id === p.id && <Check className="h-5 w-5 text-primary" aria-hidden="true" />}</span>
                    <span className="mt-0.5 block text-sm text-muted-foreground">{businessesText(p.businesses)} · {placesText(p.seats)}</span>
                  </Button>
                ))}
              </div>
              </SetupCard>
              <SetupCard icon={ListChecks} title={`${plan.name} includes`} help="Everything in the plan" bodyClassName="space-y-1 p-4 text-sm" data-testid="bp-includes">
                {FEATURES.map((f) => <p key={f} className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />{f}</p>)}
              </SetupCard>
              {periods.length > 1 && <SetupCard icon={Banknote} title="How often do you pay?" help="Yearly can save you months">
              <div className="flex gap-3" role="radiogroup" aria-label="Billing">
                {(["monthly", "yearly"] as PayPeriod[]).map((p) => (
                  <Button key={p} type="button" variant="ghost" role="radio" aria-checked={wanted === p} onClick={() => setPeriod(p)} data-testid={`bp-${p}`} className={cn(pick, wanted === p ? "border-primary bg-primary/5 hover:bg-primary/5" : "bg-card")}>
                    <span className="text-sm font-extrabold">{p === "yearly" ? "Yearly" : "Monthly"}</span>
                    <span className="mt-1 block"><Money amount={planPrice(plan, p)} currency={currency} className="text-xl" /></span>
                    <span className="block text-xs text-muted-foreground">{p === "yearly" ? (planMonthsFree(plan) > 0 ? `${planMonthsFree(plan)} month${planMonthsFree(plan) === 1 ? "" : "s"} free` : "One payment a year") : "Pay each month"}</span>
                  </Button>
                ))}
              </div>
              </SetupCard>}
              {periods.length === 1 && wanted && <p className="text-sm font-semibold" data-testid="bp-only-period">{wanted === "yearly" ? "Yearly" : "Monthly"}: <Money amount={planPrice(plan, wanted)} currency={currency} /></p>}
              {bankReady && btcReady && (
                <Tabs label="How to pay" value={showBtc ? "bitcoin" : "bank"} onChange={(id) => setTab(id as "bank" | "bitcoin")} size="lg" fullWidth idPrefix="bp-pay" testIdPrefix="bp-tab" options={[{ id: "bank", label: "Bank transfer", icon: Landmark }, { id: "bitcoin", label: "Bitcoin" }]} />
              )}
              {showBtc && wanted && <BitcoinPay period={wanted} pending={null} confirmations={btc.confirmations} onChanged={load} planId={plan.id} product="Business Pro" />}
              {!showBtc && wanted && settings && (
                <>
                  <SetupCard icon={ListChecks} title="How to pay" help="Four steps in your bank app" bodyClassName="space-y-1.5 p-4 text-sm leading-relaxed">
                    <p>1. Open your bank app.</p>
                    <p>2. Send <b>{currency} {planPrice(plan, wanted).toFixed(2)}</b> to one of the accounts below.</p>
                    <p>3. Put your reference in the description.</p>
                    <p>4. Tap <b>I have paid</b>. Your plan turns on within a day.</p>
                    {settings.instructions && <p className="pt-1 text-muted-foreground">{settings.instructions}</p>}
                  </SetupCard>
                  <SetupCard icon={Copy} title="Your payment reference" help="Put it in the description of your payment">
                    <div className="flex items-center gap-3 rounded-2xl bg-muted p-3">
                      <p className="flex-1 text-2xl font-black tracking-wider" data-testid="bp-reference">{reference}</p>
                      <Button type="button" variant="outline" onClick={copy}>{copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}{copied ? "Copied" : "Copy"}</Button>
                    </div>
                  </SetupCard>
                  {settings.accounts.map((a, i) => (
                    <SetupCard key={i} icon={Landmark} title={a.bank} help="Send your payment here" bodyClassName="space-y-1 p-4 text-sm" data-testid="bp-account">
                      {a.name && <p className="flex justify-between gap-3"><span className="text-muted-foreground">Account name</span><b>{a.name}</b></p>}
                      <p className="flex justify-between gap-3"><span className="text-muted-foreground">Account number</span><b>{a.number}</b></p>
                      <p className="flex justify-between gap-3"><span className="text-muted-foreground">Currency</span><b>{a.currency}</b></p>
                    </SetupCard>
                  ))}
                  <Msg error={error} />
                  <div className="flex justify-end"><Button size="xl" className="w-full sm:w-auto sm:px-8" onClick={iPaid} disabled={busy} data-testid="bp-paid"><Check className="h-5 w-5" aria-hidden="true" />I have paid</Button></div>
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
