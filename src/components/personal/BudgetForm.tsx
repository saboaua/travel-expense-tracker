"use client";

import { TileButton } from "@/components/ui/TileButton";
import { ToggleChip } from "@/components/ui/chip";
import { Bell, CalendarDays, Gauge, Wallet } from "lucide-react";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { SetupCard } from "@/components/ui/setup-card";
import { Tabs } from "@/components/ui/tabs";
import { setupNeeded } from "@/lib/setup-message";
import { Switch } from "@/components/ui/switch";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { BUDGET_AREAS, monthsToFreeze, parseBudgetInput, pickBudget, type BudgetCurrency, type BudgetSetting } from "@/lib/personal/budget";
import { fetchBudgets, fetchPeriodRule } from "@/lib/personal/budget-data";
import { CALENDAR, periodFor, ruleSummary, type PeriodRule } from "@/lib/personal/budget-period";
import { AREA_STYLE } from "@/components/personal/BudgetCard";
import { todayISO } from "@/lib/utils";
import { useReceiptTypes } from "@/lib/use-receipt-types";
import { saveReceiptType } from "@/lib/receipt-types-data";
import { TypeIcon } from "@/components/receipt-types/TypeIcon";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

const label = "mb-1.5 block text-[13px] font-bold";
/** Where you set the monthly budget: the amount, whether it is for every month or one, optional limits for each area, and an alert. */
export function BudgetForm() {
  const router = useRouter();
  const today = todayISO();
  // the month the running period is named after (December, when your December period started on 24 Nov)
  const [thisMonth, setThisMonth] = useState(`${today.slice(0, 7)}-01`);
  const monthName = new Date(`${thisMonth}T12:00:00`).toLocaleString("en-US", { month: "long" });
  const [mode, setMode] = useState<PeriodRule["mode"]>("calendar");
  const [day, setDay] = useState("24");
  const [lastDay, setLastDay] = useState(false);
  const [pays, setPays] = useState<"same" | "next">("next");
  const [periodSaved, setPeriodSaved] = useState(false);
  const [periodMissing, setPeriodMissing] = useState(false);
  /** opened from an earlier period's card: the budget of that month only (?month=YYYY-MM-01) */
  const [past, setPast] = useState<string | null>(null);
  const dayNum = Math.round(Number(day));
  const dayOk = lastDay || (Number.isFinite(dayNum) && dayNum >= 1 && dayNum <= 28);
  const draftRule: PeriodRule = mode === "payday" && dayOk ? { mode: "payday", day: lastDay ? 0 : dayNum, pays } : CALENDAR;
  const [loaded, setLoaded] = useState(false);
  const [rows, setRows] = useState<BudgetSetting[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [setupMissing, setSetupMissing] = useState(false);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<BudgetCurrency>("AWG");
  const [onlyThisMonth, setOnlyThisMonth] = useState(false);
  const [useLimits, setUseLimits] = useState(false);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [alertOn, setAlertOn] = useState(false);
  const { types, reload: reloadTypes } = useReceiptTypes();
  const [typeLimits, setTypeLimits] = useState<Record<string, string>>({});
  const onDashboard = types.filter((t) => t.show_in_budget).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const typeLimitText = (t: { id: string; monthly_limit: number | null }) => typeLimits[t.id] ?? (t.monthly_limit ? String(t.monthly_limit) : "");
  const [busy, setBusy] = useState(false);

  const fill = (b: BudgetSetting | null) => {
    setAmount(b ? String(b.amount) : "");
    setCurrency(b?.currency ?? "AWG");
    setUseLimits(!!b && Object.keys(b.limits).length > 0);
    setLimits(Object.fromEntries(BUDGET_AREAS.map((a) => [a.key, b?.limits[a.key] ? String(b.limits[a.key]) : ""])));
    setAlertOn(!!b?.alert_at_80);
  };

  useEffect(() => {
    let alive = true;
    const sb = createClient();
    Promise.all([fetchBudgets(sb), fetchPeriodRule(sb)]).then(([{ rows: r, missing }, pr]) => {
      if (!alive) return;
      if (missing) { setError(setupNeeded("The monthly budget", "migration_budget.sql")); setSetupMissing(true); }
      const current = periodFor(pr.rule, today).month;
      const asked = new URLSearchParams(window.location.search).get("month") ?? "";
      const month = /^\d{4}-\d{2}-01$/.test(asked) && asked < current ? asked : current;
      if (month !== current) setPast(month);
      setThisMonth(month);
      setPeriodSaved(pr.saved);
      setPeriodMissing(pr.missing);
      if (pr.rule.mode === "payday") { setMode("payday"); setLastDay(pr.rule.day === 0); setDay(pr.rule.day === 0 ? "24" : String(pr.rule.day)); setPays(pr.rule.pays); }
      setRows(r);
      fill(pickBudget(r, month));
      setOnlyThisMonth(month !== current || !!r.find((x) => x.month === month));
      setLoaded(true);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once when the page opens
  }, []);

  // Switching between "every month" and "only this month" shows the budget that applies to that choice
  const choose = (only: boolean) => {
    setOnlyThisMonth(only);
    fill((only ? rows.find((x) => x.month === thisMonth) : rows.find((x) => !x.month)) ?? pickBudget(rows, thisMonth));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const value = parseBudgetInput(amount);
    if (value == null) return setError("Type how much you plan to spend each month.");
    const out: Record<string, number> = {};
    if (useLimits) for (const a of BUDGET_AREAS) { const n = parseBudgetInput(limits[a.key] ?? ""); if (n != null) out[a.key] = n; }
    setBusy(true);
    const supabase = createClient();
    // Limits for your own types live on the type itself, so the type page and this form always agree
    if (useLimits) {
      for (const t of onDashboard) {
        const n = parseBudgetInput(typeLimitText(t));
        if (n === t.monthly_limit || (n == null && !t.monthly_limit)) continue;
        const r = await saveReceiptType(supabase, { name: t.name, icon: t.icon, color: t.color, show_in_budget: t.show_in_budget, monthly_limit: n }, t.id);
        if (r.error) { setBusy(false); return setError("Could not save the limit for " + t.name + ". Check your connection."); }
      }
      reloadTypes();
    }
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { setBusy(false); return setError("Sign in again to save."); }
    // the period setting is saved with the budget (only when it changed or is not the calendar month)
    if (mode === "payday" && !dayOk) { setBusy(false); return setError("Type a payday between 1 and 28, or choose the last day of the month."); }
    if (!past && (mode === "payday" || periodSaved)) {
      const pbody = { user_id: session.user.id, mode: draftRule.mode, start_day: draftRule.mode === "payday" ? draftRule.day : 1, pays_for: draftRule.mode === "payday" ? draftRule.pays : "next" };
      const { error: pe } = await supabase.from("personal_budget_period").upsert(pbody, { onConflict: "user_id" });
      if (pe) { setBusy(false); return setError(/relation|schema cache|does not exist/i.test(pe.message) ? setupNeeded("The budget period", "migration_budget_period.sql") : "Could not save the budget period. Check your connection."); }
    }
    // a budget "only for this month" belongs to the month the period is named after
    const month = past ?? (onlyThisMonth ? periodFor(draftRule, today).month : null);
    const existing = rows.find((x) => (x.month ?? null) === month);
    const body = { user_id: session.user.id, month, amount: value, currency, limits: out, alert_at_80: alertOn };
    // changing the "every month" budget must not rewrite the months already gone: they keep the old numbers
    if (month === null && existing?.id && (existing.amount !== value || existing.currency !== currency || JSON.stringify(existing.limits) !== JSON.stringify(out))) {
      const { data: made } = await supabase.from("personal_budgets").select("created_at").eq("id", existing.id).limit(1);
      const keep = monthsToFreeze((made as { created_at?: string }[] | null)?.[0]?.created_at, periodFor(draftRule, today).month, rows);
      if (keep.length) {
        const { error: fe } = await supabase.from("personal_budgets").insert(keep.map((m) => ({ user_id: session.user.id, month: m, amount: existing.amount, currency: existing.currency, limits: existing.limits, alert_at_80: existing.alert_at_80 })));
        if (fe) { setBusy(false); return setError("Could not keep the earlier months as they were. Check your connection."); }
      }
    }
    const { error: err } = existing?.id ? await supabase.from("personal_budgets").update(body).eq("id", existing.id) : await supabase.from("personal_budgets").insert(body);
    setBusy(false);
    if (err) return setError(/relation|schema cache|does not exist/i.test(err.message) ? setupNeeded("The monthly budget", "migration_budget.sql") : "Could not save the budget. Check your connection.");
    router.push("/");
  };

  const remove = async () => {
    const existing = rows.find((x) => (x.month ?? null) === (onlyThisMonth ? thisMonth : null));
    if (!existing?.id) return;
    setBusy(true);
    const { error: err } = await createClient().from("personal_budgets").delete().eq("id", existing.id);
    setBusy(false);
    if (err) return setError("Could not remove the budget. Check your connection.");
    router.push("/");
  };

  const hasSaved = rows.some((x) => (x.month ?? null) === (onlyThisMonth ? thisMonth : null));
  return (
    <div className={`${PAGE_WIDTH.wide} p-4 pb-28 md:p-8`}>
      <BackLink href="/personal">Personal</BackLink>
      <PageHeader plain icon={<TileButton id="budget" icon={Wallet} tone="spend" />} title="Monthly budget" description="What you plan to spend each month. Groceries, utilities, quick spends, fuel and house costs are counted against it." />
      {error && <Alert className="mt-3">{error}</Alert>}

      <form onSubmit={save} className="mt-4 space-y-3 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start lg:gap-x-6 lg:gap-y-3 lg:space-y-0" data-testid="budget-form">
        <SetupCard icon={Wallet} title="The budget" help="How much, and for which months" bodyClassName="space-y-4">
          <div>
            <label htmlFor="bg-amount" className={label}>Budget per month</label>
            <div className="flex items-center gap-2 rounded-xl border bg-background px-3">
              <input id="bg-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" disabled={!loaded} className="h-14 min-w-0 flex-1 bg-transparent text-2xl font-bold tabular-nums outline-none" />
              <Tabs semantics="group" size="sm" label="Currency" value={currency} onChange={(v) => setCurrency(v as "AWG" | "USD")} options={[{ id: "AWG", label: "AWG" }, { id: "USD", label: "USD" }]} />
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">Spending in another currency is converted to this one.</p>
          </div>
          {past ? (
            <p className="rounded-lg bg-primary/5 px-3 py-2 text-[13px] leading-snug" data-testid="budget-past-note">This is the budget for {monthName} only. Other months are not changed.</p>
          ) : (
          <div>
            <span className={label} id="bg-applies">Applies to</span>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="bg-applies">
              <ToggleChip onClick={() => choose(false)} on={!onlyThisMonth}>Every month</ToggleChip>
              <ToggleChip onClick={() => choose(true)} on={onlyThisMonth}>Only {monthName}</ToggleChip>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">Change it for one month without touching the others. Earlier months keep the budget they had.</p>
          </div>
          )}
        </SetupCard>

        <SetupCard icon={CalendarDays} title="Budget period" help="Calendar month or from your payday" bodyClassName="space-y-3" data-testid="budget-period">
          <div>
            <span className={label} id="bg-period">Budget period</span>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="bg-period">
              <ToggleChip onClick={() => setMode("calendar")} on={mode === "calendar"} data-testid="period-calendar">Calendar month</ToggleChip>
              <ToggleChip onClick={() => setMode("payday")} on={mode === "payday"} data-testid="period-payday">From my payday</ToggleChip>
            </div>
          </div>
          {mode === "payday" && (
            <div className="space-y-3" data-testid="period-payday-fields">
              <div>
                <label htmlFor="bg-payday" className={label}>My payday is on day</label>
                <div className="flex flex-wrap items-center gap-2">
                  <input id="bg-payday" inputMode="numeric" autoComplete="off" value={lastDay ? "" : day} disabled={lastDay} onChange={(e) => setDay(e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="24" className="h-11 w-20 rounded-xl border bg-background px-3 text-center text-[15px] font-semibold tabular-nums disabled:opacity-40" data-testid="period-day" />
                  <ToggleChip onClick={() => setLastDay(!lastDay)} on={lastDay} data-testid="period-lastday">Last day of the month</ToggleChip>
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">Days 1 to 28, so it exists in every month.</p>
              </div>
              <div>
                <span className={label} id="bg-pays">It pays for</span>
                <div className="flex flex-wrap gap-2" role="group" aria-labelledby="bg-pays">
                  <ToggleChip onClick={() => setPays("same")} on={pays === "same"} data-testid="period-same">The same month</ToggleChip>
                  <ToggleChip onClick={() => setPays("next")} on={pays === "next"} data-testid="period-next">The next month</ToggleChip>
                </div>
              </div>
            </div>
          )}
          <p className="rounded-lg bg-primary/5 px-3 py-2 text-[13px] leading-snug" data-testid="period-summary">{mode === "payday" && !dayOk ? "Type a payday between 1 and 28." : `${ruleSummary(draftRule, today)}${draftRule.mode === "payday" ? " Earlier periods are worked out the same way." : ""}`}</p>
          {periodMissing && <p className="text-xs text-red-600">{setupNeeded("The budget period", "migration_budget_period.sql")}</p>}
        </SetupCard>

        <SetupCard icon={Gauge} title="Limits for each area" help="Optional. Leave blank for no limit." end={<Switch checked={useLimits} onChange={setUseLimits} label="Limits for each area" />}>
          {useLimits && (
            <div className="mt-2" data-testid="budget-limits">
              {BUDGET_AREAS.map((a, i) => {
                const { color, icon: Icon } = AREA_STYLE[a.key];
                return (
                  <div key={a.key} className={`flex min-h-[60px] items-center gap-2.5 ${i ? "border-t" : ""}`}>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]" style={{ background: `${color}1a`, color }}><Icon className="h-[17px] w-[17px]" aria-hidden="true" /></span>
                    <label htmlFor={`bg-limit-${a.key}`} className="flex-1 text-[15px] font-bold">{a.label}</label>
                    <input id={`bg-limit-${a.key}`} inputMode="decimal" autoComplete="off" value={limits[a.key] ?? ""} onChange={(e) => setLimits({ ...limits, [a.key]: e.target.value })} placeholder="No limit" className="h-11 w-28 rounded-xl border bg-background px-3 text-[15px] tabular-nums" />
                  </div>
                );
              })}
              {onDashboard.length > 0 && (
                <div className="mt-2 border-t pt-3" data-testid="budget-type-limits">
                  <p className="text-[13px] font-bold text-muted-foreground">Your own types on the dashboard</p>
                  {onDashboard.map((t, i) => (
                    <div key={t.id} className={`flex min-h-[60px] items-center gap-2.5 ${i ? "border-t" : ""}`}>
                      <TypeIcon icon={t.icon} color={t.color} className="h-8 w-8" />
                      <label htmlFor={`bg-type-limit-${t.id}`} className="flex-1 text-[15px] font-bold">{t.name}</label>
                      <input id={`bg-type-limit-${t.id}`} inputMode="decimal" autoComplete="off" value={typeLimitText(t)} onChange={(e) => setTypeLimits({ ...typeLimits, [t.id]: e.target.value })} placeholder="No limit" className="h-11 w-28 rounded-xl border bg-background px-3 text-[15px] tabular-nums" />
                    </div>
                  ))}
                  <p className="pt-2 text-xs leading-snug text-muted-foreground">Types with the dashboard switch off share the Other line, which has no limit of its own. Turn a type on in Personal &gt; Other to give it one.</p>
                </div>
              )}
            </div>
          )}
        </SetupCard>

        <SetupCard icon={Bell} title="Alerts" help="A phone alert as you get close" end={<Switch checked={alertOn} onChange={setAlertOn} label="Tell me at 80%" />}>
          <span className="min-w-0 flex-1"><b className="block text-[15px]">Tell me at 80%</b><span className="block text-[13px] text-muted-foreground">A phone alert when you get close, when it is all used and if you go over, plus one the day before a new payday period starts. It never shows an amount.</span></span>
        </SetupCard>

        <Button type="submit" disabled={busy || !loaded || setupMissing} className="h-[52px] w-full text-base lg:col-span-2 lg:w-64" data-testid="budget-save">{busy ? "Saving…" : "Save budget"}</Button>
        {hasSaved && <Button variant="ghost" type="button" onClick={remove} disabled={busy} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto p-0 inline-flex min-h-11 w-full items-center justify-center text-sm font-semibold text-red-600 hover:text-red-700" data-testid="budget-remove">Remove this budget</Button>}
      </form>
    </div>
  );
}
