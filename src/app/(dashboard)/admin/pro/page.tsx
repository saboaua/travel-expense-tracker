"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Banknote, CalendarClock, CircleAlert, Clock, Crown, Lock, Check, User, Briefcase, type LucideIcon } from "lucide-react";
import { BackLink } from "@/components/ui/page-header";
import { SetupCard, StatusChip } from "@/components/ui/setup-card";
import { AdminTitle } from "@/components/admin/AdminTitle";
import { ProTabs } from "./ProRail";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Embedded } from "@/components/admin/pro-embed";
import { ProPriceForm } from "@/components/admin/ProPriceForm";
import { planCards } from "@/lib/plan-cards";
import { DEFAULT_LIMITS, type Limits } from "@/lib/limits";
import { monthsFree, type PaymentSettings } from "@/lib/payments";
import { TIER_LABEL, withOverrides, type Tier } from "@/lib/plan-tiers";
import { LimitsPart } from "@/components/admin/pro-parts/LimitsPart";
import { BusinessPlansPart } from "@/components/admin/pro-parts/BusinessPlansPart";
import { PlanFeaturesPart } from "@/components/admin/pro-parts/PlanFeaturesPart";
import { GrandfatherPart } from "@/components/admin/pro-parts/GrandfatherPart";

type Person = { id: string; name: string; role: string; plan: { period: string; ends_on: string | null } | null; business?: { plan_name: string; ends_on: string | null } | null };
type BizPlan = { id: string; name: string; monthly_price: number; yearly_price: number; active: boolean };
type Sheet = "free" | "pro" | "business" | "features" | "split" | null;

const TIER_ICON: Record<Tier, LucideIcon> = { free: User, pro: Crown, business: Briefcase };
const live = (e: string | null | undefined, today: string) => !e || e >= today;
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export default function AdminPlansTab() {
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [today, setToday] = useState("");
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [biz, setBiz] = useState<BizPlan[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [tiers, setTiers] = useState<Record<string, Tier>>({});
  const [split, setSplit] = useState<{ from: string | null; keeping: number }>({ from: null, keeping: 0 });
  const [limits, setLimits] = useState<Limits>(DEFAULT_LIMITS);
  const [sheet, setSheet] = useState<Sheet>(null);

  const load = useCallback(async () => {
    const get = (u: string) => fetch(u).then((r) => r.json()).catch(() => ({}));
    const [pl, ps, bp, ov, rules] = await Promise.all([get("/api/admin/plans"), get("/api/admin/payment-settings"), get("/api/admin/business-plans"), get("/api/admin/pro-overview"), get("/api/admin/plan-rules")]);
    if (pl.error && !pl.people) setError(pl.error);
    setPeople(pl.people ?? []); setToday(pl.today ?? "");
    if (ps.settings) setSettings({ ...ps.settings, monthly_price: Number(ps.settings.monthly_price), yearly_price: Number(ps.settings.yearly_price) });
    setBiz(Array.isArray(bp.plans) ? bp.plans.map((p: BizPlan) => ({ ...p, monthly_price: Number(p.monthly_price), yearly_price: Number(p.yearly_price) })) : []);
    setWaiting(ov.waiting ?? 0);
    if (ov.limits) setLimits(ov.limits);
    setTiers(rules.rules?.tiers ?? {});
    setSplit({ from: rules.rules?.split_from ?? null, keeping: rules.keeping ?? 0 });
    setLoaded(true);
  }, []);
  useEffect(() => { load(); }, [load]);
  const close = () => { setSheet(null); load(); };

  const counts = useMemo(() => {
    const members = people.filter((p) => p.role !== "admin");
    const business = members.filter((p) => p.business && live(p.business.ends_on, today));
    const pro = members.filter((p) => !(p.business && live(p.business.ends_on, today)) && p.plan && live(p.plan.ends_on, today));
    const soon = [...business.map((p) => ({ name: p.name, ends: p.business!.ends_on })), ...pro.map((p) => ({ name: p.name, ends: p.plan!.ends_on }))].filter((x) => x.ends && x.ends <= addDays(today, 14)).sort((a, b) => (a.ends! < b.ends! ? -1 : 1));
    return { business: business.length, pro: pro.length, free: members.length - business.length - pro.length, soon };
  }, [people, today]);

  const cards = useMemo(() => planCards(withOverrides(tiers), limits, 4), [tiers, limits]);
  const currency = settings?.currency ?? "USD";
  const free = settings ? monthsFree(settings) : 0;
  const activeBiz = biz.filter((b) => b.active && (b.monthly_price > 0 || b.yearly_price > 0)).sort((a, b) => a.monthly_price - b.monthly_price);
  const started = !!split.from && split.from <= today;

  const column = (tier: Tier, edit: Sheet, price: React.ReactNode, sub: React.ReactNode, n: number) => {
    const c = cards.find((x) => x.tier === tier)!;
    return (
      <SetupCard key={tier} icon={TIER_ICON[tier]} title={TIER_LABEL[tier]} help={`${n} ${n === 1 ? "person" : "people"}`} className="flex flex-col" bodyClassName="flex flex-1 flex-col gap-2 space-y-0" data-testid={`plan-col-${tier}`}>
        <div><div className="text-2xl font-extrabold leading-tight">{price}</div><p className="text-xs text-muted-foreground">{sub}</p></div>
        <ul className="flex-1 space-y-1.5 text-sm">
          {c.intro && <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-hidden="true" /><span>{c.intro}</span></li>}
          {c.lines.map((l) => <li key={l} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-hidden="true" /><span>{l}</span></li>)}
          {tier === "free" && <li className="flex gap-2 text-muted-foreground"><Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>Pro and Business features are locked</span></li>}
        </ul>
        <div className="flex items-center justify-between gap-2 border-t pt-3"><span className="text-xs text-muted-foreground" data-testid={`plan-count-${tier}`}>{n} {n === 1 ? "person" : "people"}</span><Button variant="outline" size="sm" onClick={() => setSheet(edit)} data-testid={`plan-edit-${tier}`}>{tier === "free" ? "Edit limits" : "Edit plan"}</Button></div>
      </SetupCard>
    );
  };

  return (
    <div className="space-y-5 p-4 md:p-8">
      <BackLink href="/admin/settings">Admin</BackLink>
      <AdminTitle title="Pro plan" sub="What Free, Pro and Business include, what they cost, and who has them" icon={Crown} tone="badges" chips={loaded ? <StatusChip soft>{counts.free + counts.pro + counts.business} people</StatusChip> : undefined} />
      <ProTabs />
      {error && <Alert>{error}</Alert>}
      {!loaded && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {loaded && (
        <>
          {waiting > 0 && (
            <div className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-950 dark:border-red-900 dark:bg-red-950 dark:text-red-50" data-testid="pro-waiting">
              <CircleAlert className="h-6 w-6 shrink-0 text-red-700" aria-hidden="true" />
              <div className="min-w-0 flex-1"><p className="text-[15px] font-extrabold">{waiting} payment{waiting === 1 ? "" : "s"} to check</p><p className="text-[12.5px]">Check them and turn the plan on.</p></div>
              <Link href="/admin/pro/payments" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground" data-testid="pro-review">Review</Link>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-muted px-4 py-3 text-sm" data-testid="split-banner">
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 font-semibold">{!split.from ? "Business features are still part of Pro. Nothing has moved yet." : started ? `Business features moved to Business on ${split.from}. ${split.keeping} current Pro ${split.keeping === 1 ? "person keeps" : "people keep"} them.` : `Business features move to Business on ${split.from}. Until then nothing changes.`}</span>
            <Button variant="outline" size="sm" onClick={() => setSheet("split")} data-testid="split-change">{split.from ? "Change" : "Set the day"}</Button>
          </div>
          <div className="grid gap-3 lg:grid-cols-3" data-testid="plan-columns">
            {column("free", "free", <Money amount={0} currency={currency} />, "Everyone", counts.free)}
            {column("pro", "pro", settings && settings.monthly_price > 0 ? <><Money amount={settings.monthly_price} currency={currency} /> <span className="text-sm font-semibold text-muted-foreground">a month</span></> : <span className="text-base text-muted-foreground">No price set</span>, settings && settings.yearly_price > 0 ? <><Money amount={settings.yearly_price} currency={currency} className="text-xs" /> a year{free > 0 ? `, ${free} ${free === 1 ? "month" : "months"} free` : ""}</> : "Set the price under Edit plan", counts.pro)}
            {column("business", "business", activeBiz[0] ? <><span className="text-sm font-semibold text-muted-foreground">From </span><Money amount={activeBiz[0].monthly_price || activeBiz[0].yearly_price} currency={currency} /> <span className="text-sm font-semibold text-muted-foreground">{activeBiz[0].monthly_price ? "a month" : "a year"}</span></> : <span className="text-base text-muted-foreground">No price set</span>, activeBiz.length ? `${activeBiz.length} ${activeBiz.length === 1 ? "plan" : "plans"} on sale` : "Add a plan under Edit plan", counts.business)}
          </div>
          <div className="flex justify-end"><Button variant="outline" onClick={() => setSheet("features")} data-testid="plan-features-open">Choose which plan has each feature</Button></div>
          <div className="grid gap-3 md:grid-cols-2">
            <SetupCard icon={CalendarClock} title="Ending soon" help="Next 14 days" bodyClassName="space-y-1">
              {counts.soon.length === 0 ? <p className="text-sm text-muted-foreground">Nobody&apos;s plan ends soon.</p> : <ul className="divide-y text-sm">{counts.soon.slice(0, 6).map((x, i) => <li key={i} className="flex justify-between py-1.5"><span className="truncate">{x.name}</span><span className="text-muted-foreground">{x.ends}</span></li>)}</ul>}
              <Link href="/admin/pro/people" className="inline-block pt-1 text-sm font-bold text-primary">Open People</Link></SetupCard>
            <SetupCard icon={Banknote} title="Payments" help={waiting ? `${waiting} to check` : "Nothing to check"} bodyClassName="space-y-1"><p className="text-sm text-muted-foreground">{waiting ? `${waiting} to check.` : "Nothing to check."} Bank accounts and Bitcoin are set on the Payments tab.</p><Link href="/admin/pro/payments" className="inline-block pt-1 text-sm font-bold text-primary">Open Payments</Link></SetupCard>
          </div>
        </>
      )}
      {sheet === "free" && <BottomSheet title="Free plan limits" onClose={close} wide tall testId="sheet-free"><Embedded><LimitsPart /></Embedded></BottomSheet>}
      {sheet === "pro" && <BottomSheet title="Pro plan" onClose={close} wide tall testId="sheet-pro"><ProPriceForm /></BottomSheet>}
      {sheet === "business" && <BottomSheet title="Business plans" onClose={close} wide tall testId="sheet-business"><Embedded><BusinessPlansPart /></Embedded></BottomSheet>}
      {sheet === "features" && <BottomSheet title="Plan features" onClose={close} wide tall testId="sheet-features"><Embedded><PlanFeaturesPart /></Embedded></BottomSheet>}
      {sheet === "split" && <BottomSheet title="Current Pro people" onClose={close} wide tall testId="sheet-split"><Embedded><GrandfatherPart /></Embedded></BottomSheet>}
    </div>
  );
}
