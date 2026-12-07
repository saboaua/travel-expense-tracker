"use client";

import { useEffect, useMemo, useState } from "react";
import { Money } from "@/components/ui/money";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { spentByArea, spentByTypeId, uncountedEntries, utilitiesDueAmount, type SpentArea } from "@/lib/personal/budget";
import { fetchCurrentPeriod, fetchMonthInputs } from "@/lib/personal/budget-data";
import { periodName } from "@/lib/personal/budget-period";
import { slices, share, pieSlices, type PieKey } from "@/lib/personal/where-it-goes";
import { fetchMonthRaw, monthReport, type MainTotal } from "@/lib/personal/month-report";
import { Tabs } from "@/components/ui/tabs";
import { AREA_STYLE } from "@/components/personal/BudgetCard";
import { formatCurrency, todayISO } from "@/lib/utils";
import { dominantCurrency, type BudgetCurrency } from "@/lib/personal/money";

const LABEL: Record<PieKey, string> = { types: "Receipt types", groceries: "Groceries", shopping: "Shopping", utilities: "Utilities", quick: "Quick spend", fuel: "Fuel", house: "House & repairs", savings: "Savings" };
const HREF: Record<PieKey, string> = { types: "/personal/types", groceries: "/personal/groceries", shopping: "/personal/shopping", utilities: "/personal/utilities", quick: "/personal/spend", fuel: "/personal/fuel", house: "/personal/house", savings: "/personal/savings" };
const colorOf = (k: PieKey) => (k === "types" ? "#64748b" : AREA_STYLE[k].color);
/** Colors for the category view: one per main category. */
const MAIN_COLOR: Record<string, string> = { Food: "#ca8a04", Shopping: "#c026d3", Home: "#ea580c", "Health & care": "#e11d48", Transport: "#0ea5e9", Bills: "#2563eb", Leisure: "#7c3aed", "Savings & other": "#0d9488" };
const topicColor = (name: string) => MAIN_COLOR[name] ?? "#475569";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Where this month's money went: groceries, utilities, savings, house and quick spends, each counted once (same rules as the budget). */
export function WhereItGoes({ currency }: { currency?: BudgetCurrency | null }) {
  const [data, setData] = useState<{ by: Record<SpentArea, number> & { types: number }; topics: MainTotal[] | null; uncounted: number; due: number; cur: BudgetCurrency } | null>(null);
  const [view, setView] = useState<"topic" | "area">("topic");
  const today = todayISO();
  const [monthName, setMonthName] = useState(MONTHS[Number(today.slice(5, 7)) - 1]);

  useEffect(() => {
    if (currency === null) return; // the page is still working out its currency; undefined means choose by what the month uses
    let alive = true;
    (async () => {
      const sb = createClient();
      // the budget's own period: the calendar month, or from your payday
      const { rule, period } = await fetchCurrentPeriod(sb, today);
      const inputs = await fetchMonthInputs(sb, period.month, undefined, rule.mode === "payday" ? period : undefined);
      if (alive) setMonthName(periodName(period));
      const cur = currency ?? dominantCurrency([...inputs.groceries, ...inputs.spends]);
      // The category view reads the calendar month line by line; a payday period has no such view, so it keeps the areas
      let topics: MainTotal[] | null = null;
      if (rule.mode !== "payday") topics = await fetchMonthRaw(sb, period.month, (await sb.auth.getUser()).data.user?.id ?? "").then((raw) => monthReport(raw, cur, period.month).byMain).catch(() => null);
      if (alive) setData({ by: { ...spentByArea(inputs, cur), types: Object.values(spentByTypeId(inputs, cur)).reduce((t, v) => t + v, 0) }, topics, uncounted: uncountedEntries(inputs, cur), due: utilitiesDueAmount(inputs, cur), cur });
    })().catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- today does not change while the page is open
  }, [currency]);

  const byTopic = !!data?.topics && view === "topic";
  const list = useMemo(() => (data ? (byTopic ? share((data.topics ?? []).map((m) => ({ key: m.main as string, value: m.total }))) : slices(data.by)) : []) as { key: string; value: number; percent: number }[], [data, byTopic]);
  const total = list.reduce((t, s) => t + s.value, 0);
  const paths = useMemo(() => pieSlices(list), [list]);
  const nameOf = (k: string) => (byTopic ? k : LABEL[k as PieKey]);
  const colorFor = (k: string) => (byTopic ? topicColor(k) : colorOf(k as PieKey));
  const [opened, setOpened] = useState<string[]>([]);
  const hrefFor = (k: string) => (byTopic ? undefined : HREF[k as PieKey]);

  if (!data) return <Card className="min-h-[120px] rounded-2xl md:col-span-2" aria-hidden="true">&nbsp;</Card>;
  const currencyShown = data.cur;
  const head = (
    <div className="flex items-center justify-between">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Where it goes</h2>
      <span className="text-[13px] font-semibold text-muted-foreground">{monthName}</span>
    </div>
  );
  const toggle = data.topics ? <Tabs label="How to group the month" size="sm" semantics="group" testIdPrefix="where-view" value={view} onChange={(v) => setView(v as "topic" | "area")} options={[{ id: "topic", label: "By category" }, { id: "area", label: "By area" }]} /> : null;
  return (
    <Card className="rounded-2xl p-4 md:col-span-2 md:p-5" data-testid="where-it-goes">
      {head}
      {toggle && <div className="mt-2" data-testid="where-toggle">{toggle}</div>}
      {total <= 0 ? (
        <div className="py-6 text-center" data-testid="where-empty">
          <p className="text-[15px] font-semibold">Nothing recorded in {monthName} yet</p>
          <p className="mt-1 text-[13px] text-muted-foreground">Scan a receipt, add a spend or pay a bill and it shows up here.</p>
        </div>
      ) : (
        <div className="lg:flex lg:items-center lg:gap-8">
          <div className="mt-3 flex flex-col items-center lg:mt-0 lg:shrink-0">
            <svg viewBox="0 0 200 200" width="220" height="220" role="img" aria-label={`Where ${monthName} went: ${list.map((s) => `${nameOf(s.key)} ${s.percent}%`).join(", ")}`} data-testid="where-pie">
              {paths.map((p) => <path key={p.key} d={p.d} fill={colorFor(p.key)} />)}
              {paths.filter((p) => p.label).map((p) => <text key={`t${p.key}`} x={p.label!.x} y={p.label!.y + 5} textAnchor="middle" fontSize="15" fontWeight="700" fill="#fff">{p.percent}%</text>)}
            </svg>
            <p className="mt-1 text-center text-[13px] text-muted-foreground">Spent in {monthName} <b className="ml-1 text-lg tabular-nums text-foreground" data-testid="where-total"><Money amount={total} currency={currencyShown} /></b></p>
          </div>
          <ul className="mt-3 min-w-0 flex-1 lg:mt-0" data-testid="where-list">
            {list.map((s, i) => {
              const href = hrefFor(s.key);
              const inner = (
                <>
                  <span className="h-3 w-3 shrink-0 rounded" style={{ background: colorFor(s.key) }} aria-hidden="true" />
                  <b className="flex-1 text-[15px]">{nameOf(s.key)}</b>
                  <b className="text-[15px] tabular-nums"><Money amount={s.value} currency={currencyShown} /></b>
                  <span className="w-10 text-right text-[13px] font-bold tabular-nums text-muted-foreground">{s.percent}%</span>
                  {href ? <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : <span className="w-4 shrink-0" aria-hidden="true" />}
                </>
              );
              const subs = byTopic ? data.topics?.find((m) => m.main === s.key)?.subs ?? [] : [];
              const isOpen = opened.includes(s.key);
              return (
                <li key={s.key} className={i ? "border-t" : ""}>
                  {byTopic
                    ? (
                      <>
                        <Button type="button" variant="ghost" aria-expanded={isOpen} onClick={() => setOpened(isOpen ? opened.filter((k) => k !== s.key) : [...opened, s.key])} data-testid={`where-${s.key}`} className="h-auto min-h-12 w-full justify-start gap-2.5 rounded-none px-0 py-2 text-left font-normal hover:bg-accent/40">
                          <span className="h-3 w-3 shrink-0 rounded" style={{ background: colorFor(s.key) }} aria-hidden="true" />
                          <b className="flex-1 text-[15px]">{nameOf(s.key)}</b>
                          <b className="text-[15px] tabular-nums"><Money amount={s.value} currency={currencyShown} /></b>
                          <span className="w-10 text-right text-[13px] font-bold tabular-nums text-muted-foreground">{s.percent}%</span>
                          <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? "" : "-rotate-90"}`} aria-hidden="true" />
                        </Button>
                        {isOpen && (
                          <ul className="mb-2 ml-6 border-l pl-3" data-testid={`where-subs-${s.key}`}>
                            {subs.map(([sub, v]) => <li key={sub} className="flex items-center justify-between py-1.5 text-[14px]"><span>{sub}</span><span className="tabular-nums text-muted-foreground"><Money amount={v} currency={currencyShown} /></span></li>)}
                          </ul>
                        )}
                      </>
                    )
                    : href
                      ? <Link href={href} data-testid={`where-${s.key}`} className="flex min-h-12 items-center gap-2.5 py-2 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{inner}</Link>
                      : <div data-testid={`where-${s.key}`} className="flex min-h-12 items-center gap-2.5 py-2">{inner}</div>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {data.due > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="where-due">{formatCurrency(data.due, currencyShown)} of utilities is due and not counted until you pay it.</p>}
      {data.uncounted > 0 && <p className="mt-2 text-xs text-muted-foreground" data-testid="where-uncounted">{data.uncounted} {data.uncounted === 1 ? "entry is" : "entries are"} in another currency and not counted here.</p>}
    </Card>
  );
}
