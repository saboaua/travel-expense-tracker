import { PageShell } from "@/components/layout/PageShell";
import { buttonVariants } from "@/components/ui/button";
import Link from "next/link";
import { Money } from "@/components/ui/money";
import { BusinessHeader, BusinessTabs } from "@/components/layout/BusinessTabs";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/session";
import { MonthlyDownload } from "@/components/MonthlyDownload";
import { MonthlyBars } from "@/components/reports/MonthlyBars";
import { CategoryDonut } from "@/components/reports/CategoryDonut";
import { TripReportList, type TripReportRow } from "@/components/reports/TripReportList";
import { Bars } from "@/components/personal/Bars";
import { fetchAll } from "@/lib/personal/fetch-all";
import { MONTH_LONG, summarize, type ExpenseRow } from "@/lib/reports";
import { cn, formatCurrency, todayISO } from "@/lib/utils";
import { ProjectReportList, type ProjectReportRow } from "@/components/reports/ProjectReportList";
import { PROJECT_COLS, projectTotals, type BizProject } from "@/lib/business-projects";
import { loadLimits, whoIs } from "@/lib/limits-server";
import { featureLocked, gateTier, upgradeName, upgradePath } from "@/lib/limits";
import { AccountingExport } from "@/components/accounting/AccountingExport";
import { AlertTriangle, ArrowDownRight, BarChart3, Calculator, Crown, ArrowUpRight, CalendarRange, Download, FileSpreadsheet, FileText, FolderKanban, PieChart, Plane, Receipt, Store, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { Tabs } from "@/components/ui/tabs";
import { IconTile } from "@/components/ui/icon-tile";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";

export const metadata = { title: "Business reports" };

type Trip = { id: string; name: string; destination: string | null; start_date: string; end_date: string | null; status: string };

/** The change against an earlier period; with nothing to compare against it says so instead of "vs last month" with no number */
function Delta({ pct, suffix, empty }: { pct: number | null; suffix: string; empty: string }) {
  if (pct == null) return <span className="text-xs text-muted-foreground">{empty}</span>;
  const up = pct > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium ${pct === 0 ? "bg-muted text-muted-foreground" : up ? "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"}`}>
        {pct !== 0 && <Icon className="h-3 w-3" />}
        {pct > 0 ? "+" : ""}
        {pct}%
      </span>
      <span className="text-muted-foreground">{suffix}</span>
    </span>
  );
}

function Tile({ icon: Icon, label, value, children }: { icon: LucideIcon; label: string; value: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <p className="flex items-center gap-2 text-sm text-muted-foreground"><IconTile tone="reports" className="h-7 w-7 !rounded-lg"><Icon className="h-4 w-4" /></IconTile>{label}</p>
      <p className="mt-2 truncate font-mono text-2xl font-bold tracking-tight sm:text-3xl">{value}</p>
      <div className="mt-1 min-h-[1.25rem]">{children}</div>
    </div>
  );
}

function Section({ title, subtitle, icon, end, children, className = "" }: { title: string; subtitle?: string; icon: LucideIcon; end?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <SetupCard icon={icon} title={title} help={subtitle} end={end} className={className}>{children}</SetupCard>;
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const today = todayISO(); // Aruba date: avoids the UTC date flipping to tomorrow in the evening
  const currentYear = Number(today.slice(0, 4));
  const requested = parseInt(sp.year || "", 10);
  const year = Number.isFinite(requested) ? Math.min(Math.max(requested, 2000), currentYear + 1) : currentYear;

  const supabase = await createClient();
  const user = await getCurrentUser();
  // Failsafe: the middleware already sends signed-out visitors away; if one ever got here, never run a query without an owner
  if (!user) redirect("/login");

  const [expenses, tripsRes] = await Promise.all([
    fetchAll<ExpenseRow>((a, b) =>
      supabase
        .from("expenses")
        .select("amount, amount_usd, currency, category, expense_date, merchant, trip_id")
        .eq("user_id", user?.id)
        .gte("expense_date", `${year - 1}-01-01`)
        .lte("expense_date", `${year}-12-31`)
        .order("expense_date", { ascending: false })
        .order("id")
        .range(a, b)
    ).catch(() => [] as ExpenseRow[]),
    supabase.from("trips").select("id, name, destination, start_date, end_date, status").eq("user_id", user?.id).order("start_date", { ascending: false }),
  ]);

  const allTrips = (tripsRes.data || []) as Trip[];

  // Projects come after trips: each with its client, what was spent and the report downloads
  const projRes = await supabase.from("business_projects").select(PROJECT_COLS).eq("user_id", user.id).order("created_at", { ascending: false });
  const projects = (projRes.error ? [] : projRes.data ?? []) as unknown as BizProject[];
  const projRecs = projects.length ? await supabase.from("business_project_receipts").select("project_id, amount, currency, amount_usd, category").eq("user_id", user.id).limit(20000) : { data: [] };
  const projRows: ProjectReportRow[] = projects.map((p) => {
    const mine = ((projRecs.data ?? []) as { project_id: string; amount: number; currency: string | null; amount_usd: number | null; category: string | null }[]).filter((r) => r.project_id === p.id);
    const t = projectTotals(mine, p.budget != null ? Number(p.budget) : null);
    return { id: p.id, name: p.name, client: p.client_name, status: p.status, total: t.total, count: t.count, budget: p.budget != null ? Number(p.budget) : null };
  });
  const limits = await loadLimits(supabase);
  const reportsLocked = featureLocked(limits, await whoIs(supabase, user.id, limits), "trip_reports", today);
  const reportsPlan = gateTier(limits, "trip_reports");
  const s = summarize(expenses, year, today.slice(0, 7));

  // Trips that overlap the year or have expenses in it
  const yStart = `${year}-01-01`;
  const yEnd = `${year}-12-31`;
  const tripRows: TripReportRow[] = allTrips
    .filter((t) => (t.start_date <= yEnd && (t.end_date || t.start_date) >= yStart) || s.tripTotals[t.id])
    .map((t) => ({ ...t, total: s.tripTotals[t.id]?.total || 0, count: s.tripTotals[t.id]?.count || 0 }));

  const years = Array.from(new Set([currentYear, year, ...allTrips.map((t) => Number(t.start_date.slice(0, 4)))])).sort((a, b) => b - a).slice(0, 6);
  const fmt = (n: number) => formatCurrency(n, "USD");
  const isCurrent = year === currentYear;
  const activeMonths = s.monthly.filter((v) => v > 0).length;
  const empty = s.expenseCount === 0 && tripRows.length === 0;

  return (
    <PageShell size="wide" className="pb-28 md:pb-8">
      <BusinessHeader
        title="Business reports"
        description="See what your business trips cost and export your reports."
        icon={FileText}
        tone="reports"
        actions={reportsLocked ? (
          <Link href={upgradePath(reportsPlan)} className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-auto")} data-testid="year-excel-pro"><Crown className="h-4 w-4 text-amber-600" /> Export {year}</Link>
        ) : (
          <a href={`/api/export/year/${year}/excel`} className={cn(buttonVariants(), "w-full sm:w-auto")}>
            <Download className="h-4 w-4" /> Export {year}
          </a>
        )}
      />
      <BusinessTabs title="Reports" description="Business travel spending in USD, using the rate saved with each expense" />
      <Tabs semantics="nav" label="Report year" value={String(year)} options={years.map((y) => ({ id: String(y), label: String(y), icon: CalendarRange, href: y === currentYear ? "/reports" : `/reports?year=${y}` }))} />

      {s.missingUsd > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {s.missingUsd} expense{s.missingUsd !== 1 ? "s were" : " was"} saved in another currency without a USD value, so {s.missingUsd !== 1 ? "they are" : "it is"} not counted in these totals. Open the trip and add the exchange rate to include {s.missingUsd !== 1 ? "them" : "it"}.
          </p>
        </div>
      )}

      {empty ? (
        <SetupCard icon={Receipt} title={`No expenses in ${year}`} help="Add a trip and scan a receipt to see your reports here.">
          <Link href="/trips/new" className={buttonVariants()}>New trip</Link>
        </SetupCard>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
            <Tile icon={Wallet} label={`${year} total`} value={<Money amount={s.total} currency="USD" />}>
              <Delta pct={s.yearChangePct} suffix={`vs ${year - 1}`} empty={`no ${year - 1} data`} />
            </Tile>
            <Tile icon={CalendarRange} label={isCurrent ? "This month" : "Peak month"} value={<Money amount={s.focusMonthTotal} currency="USD" />}>
              {isCurrent ? <Delta pct={s.focusMonthChangePct} suffix="vs last month" empty="no spending last month" /> : <span className="text-xs text-muted-foreground">{MONTH_LONG[s.focusMonthIndex]}</span>}
            </Tile>
            <Tile icon={Plane} label="Trips" value={String(tripRows.length)}>
              <span className="text-xs text-muted-foreground">{s.expenseCount} expense{s.expenseCount !== 1 ? "s" : ""}</span>
            </Tile>
            <Tile icon={TrendingUp} label="Average per month" value={<Money amount={s.avgPerActiveMonth} currency="USD" />}>
              <span className="text-xs text-muted-foreground">{activeMonths} active month{activeMonths !== 1 ? "s" : ""}</span>
            </Tile>
          </div>

          <Section icon={BarChart3} title="Monthly spending" subtitle={`${year}, by expense date. Highlighted: ${MONTH_LONG[s.focusMonthIndex]}`}>
            <MonthlyBars values={s.monthly} focusIndex={s.focusMonthIndex} fmt={fmt} futureFrom={isCurrent ? Number(today.slice(5, 7)) : undefined} />
          </Section>

          <div className="grid gap-4 lg:grid-cols-5">
            <Section icon={PieChart} title="Spending by category" subtitle={`Share of ${year} total`} className="lg:col-span-3">
              <CategoryDonut slices={s.categories} total={s.total} fmt={fmt} />
            </Section>
            <Section icon={Store} title="Top merchants" subtitle={`Where the most money went in ${year}`} className="lg:col-span-2">
              {s.merchants.length === 0 ? <p className="text-sm text-muted-foreground">No merchant names recorded yet.</p> : <Bars rows={s.merchants.map((m) => ({ label: `${m.name}${m.count > 1 ? ` (${m.count}x)` : ""}`, value: m.total }))} currency="USD" />}
            </Section>
          </div>
        </>
      )}

      <Section icon={FileSpreadsheet} title="Export a month" subtitle="One Excel with every expense in that month: same columns as a trip report, plus trip name and destination">
        <div className="flex items-start gap-4">
          <MonthlyDownload defaultMonth={today.slice(0, 7)} locked={reportsLocked} upgradeHref={upgradePath(reportsPlan)} planName={upgradeName(reportsPlan)} />
        </div>
      </Section>

      <Section icon={Plane} end={<HeaderChip>{tripRows.length} trip{tripRows.length === 1 ? "" : "s"}</HeaderChip>} title="Trip reports" subtitle={`Trips in ${year}. Download Excel, or a ZIP with the Excel and receipt images`}>
        <TripReportList trips={tripRows} year={year} locked={reportsLocked} upgradeHref={upgradePath(reportsPlan)} />
      </Section>

      <Section icon={Calculator} title="Accounting" subtitle={`Journal entries of ${year} for Sage, QuickBooks, Xero and more. Part of the Business plan`}>
        <AccountingExport target={{ scope: "year", year: String(year) }} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border bg-card text-sm font-bold hover:bg-accent" />
      </Section>

      {projRows.length > 0 && (
        <Section icon={FolderKanban} end={<HeaderChip>{projRows.length} project{projRows.length === 1 ? "" : "s"}</HeaderChip>} title="Project reports" subtitle={`Each project with its client, receipts and budget. Excel and PDF are part of the ${upgradeName(reportsPlan)} plan`}>
          <ProjectReportList projects={projRows} locked={reportsLocked} upgradeHref={upgradePath(reportsPlan)} />
        </Section>
      )}
    </PageShell>
  );
}
