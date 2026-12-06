"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Users } from "lucide-react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Tabs } from "@/components/ui/tabs";
import { createClient } from "@/lib/supabase/client";
import { withColumnFallback } from "@/lib/columns";
import { loadPlanBase } from "@/lib/plan-client";
import { useLimits } from "@/lib/use-limits";
import { useMyBusinessPlan } from "@/lib/leave/use-leave";
import { BUSINESS_PLAN_COLS, onSale, planPrice, type BusinessPlan } from "@/lib/leave/business-plans";
import { PAYMENT_BASE_SETTINGS_COLS, PAYMENT_SETTINGS_COLS, monthsFree, offeredPeriods, priceFor, type PayPeriod, type PaymentSettings } from "@/lib/payments";
import { planCards } from "@/lib/plan-cards";
import { planStatus } from "@/lib/plan-status";
import { PLAN_COLS, isProActive, type PlanRow } from "@/lib/plans";
import { formatCurrency, todayISO } from "@/lib/utils";
import { PLAN_FEATURES, tierOf, type Tier } from "@/lib/plan-tiers";
import { cn } from "@/lib/utils";

const FREE_PLACES = 4;

/** Free, Pro and Business side by side. Prices and limits come from what the admin has set; the lists come from the plan registry. */
export function PlansPage() {
  const lim = useLimits();
  const biz = useMyBusinessPlan();
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [tiers, setTiers] = useState<BusinessPlan[]>([]);
  const [places, setPlaces] = useState(FREE_PLACES);
  const [period, setPeriod] = useState<PayPeriod>("yearly");
  const [own, setOwn] = useState<PlanRow | null>(null);
  const [spouse, setSpouse] = useState(false);
  const [keeps, setKeeps] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const supabase = createClient();
        const [cfg, list, set] = await Promise.all([
          withColumnFallback((cols) => supabase.from("payment_settings").select(cols).eq("id", 1).maybeSingle(), PAYMENT_SETTINGS_COLS, PAYMENT_BASE_SETTINGS_COLS),
          supabase.from("leave_business_plans").select(BUSINESS_PLAN_COLS).eq("active", true).order("sort").order("monthly_price"),
          supabase.from("leave_settings").select("free_places").eq("id", 1).maybeSingle(),
        ]);
        const { data: { session } } = await supabase.auth.getSession();
        const base = session ? await loadPlanBase(supabase, session.user.id) : null;
        const mine = session ? await supabase.from("user_plans").select(PLAN_COLS).eq("user_id", session.user.id).maybeSingle() : null;
        if (!live) return;
        if (base) { setSpouse(base.extras.spouse_pro); setKeeps(base.extras.grandfathered); }
        if (mine && !mine.error && isProActive(mine.data as PlanRow | null, todayISO())) setOwn(mine.data as PlanRow);
        if (cfg.data) { const s = cfg.data as unknown as PaymentSettings; setSettings({ ...s, monthly_price: Number(s.monthly_price), yearly_price: Number(s.yearly_price), accounts: [] }); }
        setTiers(((list.data ?? []) as unknown as BusinessPlan[]).map((p) => ({ ...p, monthly_price: Number(p.monthly_price), yearly_price: Number(p.yearly_price) })).filter(onSale));
        const n = Number((set.data as { free_places?: number } | null)?.free_places);
        if (Number.isInteger(n) && n > 0) setPlaces(n);
      } catch { /* the cards still show, without prices */ }
    })();
    return () => { live = false; };
  }, []);

  const cards = useMemo(() => planCards(PLAN_FEATURES, lim?.limits ?? null, places), [lim, places]);
  const mine: Tier | null = lim ? tierOf({ pro: lim.who.pro, business: biz.plan.running, admin: lim.who.admin }) : null;
  const periods = settings ? offeredPeriods(settings) : [];
  const shown: PayPeriod | null = periods.includes(period) ? period : periods[0] ?? null;
  const yearlyFree = settings ? monthsFree(settings) : 0;
  const lowestBiz = tiers.length ? [...tiers].sort((a, b) => planPrice(a, shown ?? "monthly") - planPrice(b, shown ?? "monthly"))[0] : null;

  return (
    <div className={`${PAGE_WIDTH.wide} space-y-5 p-4 md:p-8`}>
      <BackLink href="/personal">Personal</BackLink>
      <PageHeader title="Plans" description="Start free. Pay only for what you use." />
      {lim && (() => {
        const st = planStatus({ admin: lim.who.admin, today: todayISO(), pro: own, business: { name: biz.plan.plan_name, ends_on: biz.plan.ends_on, running: biz.plan.running }, spouse, keeps, rules: lim.limits.plan, proPrice: settings && settings.monthly_price > 0 ? `${formatCurrency(settings.monthly_price, settings.currency)} a month` : null });
        return (
          <section className="space-y-1.5 rounded-2xl border bg-card p-4" aria-label="Your plan" data-testid="plan-status">
            <p className="text-xs font-semibold text-muted-foreground">Your plan</p>
            <p className="text-lg font-extrabold" data-testid="plan-status-title">{st.title}</p>
            {st.lines.map((l) => <p key={l} className="text-sm text-muted-foreground">{l}</p>)}
            {st.change && <p className="mt-2 rounded-xl bg-muted p-3 text-sm" data-testid="plan-status-change"><b className="font-bold">What changes for you. </b>{st.change}</p>}
          </section>
        );
      })()}
      {periods.length > 1 && (
        <div className="max-w-xs"><Tabs label="Billing period" semantics="group" fullWidth testIdPrefix="plans-period" value={shown ?? "yearly"} onChange={(k) => setPeriod(k as PayPeriod)} options={[{ id: "monthly", label: "Monthly" }, { id: "yearly", label: yearlyFree > 0 ? `Yearly, ${yearlyFree} months free` : "Yearly" }]} /></div>
      )}
      <div className="grid gap-4 md:grid-cols-3" data-testid="plans-grid">
        {cards.map((c) => {
          const here = mine === c.tier;
          const price = c.tier === "free" ? null : c.tier === "pro" ? (settings && shown ? priceFor(settings, shown) : null) : lowestBiz ? planPrice(lowestBiz, shown ?? "monthly") : null;
          const cur = settings?.currency ?? "USD";
          return (
            <section key={c.tier} aria-label={`${c.title} plan`} data-testid={`plan-${c.tier}`} className={cn("flex flex-col rounded-2xl border bg-card p-5", c.tier === "business" && "border-2 border-primary")}>
              {c.tier === "business" && <span className="mb-2 w-fit rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">Includes Pro for the owner</span>}
              <h2 className="text-lg font-bold">{c.title}</h2>
              <p className="text-sm text-muted-foreground">{c.tier === "free" ? "Try everything at a small scale" : c.tier === "pro" ? "For you and your spouse" : "For your company and your team"}</p>
              <p className="mt-3 flex items-baseline gap-1.5">
                {c.tier === "free" ? <><Money amount={0} currency={cur} className="text-2xl" /><span className="text-sm text-muted-foreground">forever</span></>
                  : price != null && price > 0 ? <>{c.tier === "business" && tiers.length > 1 && <span className="text-sm text-muted-foreground">from</span>}<Money amount={price} currency={cur} className="text-2xl" /><span className="text-sm text-muted-foreground">{shown === "yearly" ? "a year" : "a month"}</span></>
                  : <span className="text-sm text-muted-foreground">Price coming soon</span>}
              </p>
              {c.intro && <p className="mt-4 text-sm font-semibold">{c.intro}</p>}
              <ul className={cn("space-y-2 text-sm", c.intro ? "mt-2" : "mt-4")}>
                {c.lines.map((l) => <li key={l} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" aria-hidden="true" /><span>{l}</span></li>)}
              </ul>
              {c.tier === "pro" && <p className="mt-3 flex gap-2 rounded-lg bg-muted p-2.5 text-sm text-muted-foreground"><Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>Add your spouse to your household and they get Pro too, at no extra cost.</span></p>}
              {c.tier === "business" && tiers.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-muted-foreground" data-testid="plans-business-tiers">
                  {tiers.map((t) => <li key={t.id} className="flex justify-between gap-2"><span>{t.name}: {t.businesses} businesses, {t.seats == null ? "unlimited people" : `${t.seats} people`}</span><span className="tabular-nums">{planPrice(t, shown ?? "monthly").toFixed(2)}</span></li>)}
                </ul>
              )}
              <div className="mt-auto pt-5">
                {here ? <Button variant="outline" block disabled data-testid={`plan-${c.tier}-cta`}>Your current plan</Button>
                  : c.tier === "free" ? <span className="block text-center text-sm text-muted-foreground">Included for everyone</span>
                  : <Link href={c.tier === "pro" ? "/personal/pro" : "/business/leave/plans"} className={buttonVariants({ variant: c.tier === "business" ? "default" : "outline", block: true })} data-testid={`plan-${c.tier}-cta`}>{c.tier === "pro" ? "Get Pro" : "Start a business plan"}</Link>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
