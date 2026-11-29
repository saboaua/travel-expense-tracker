"use client";

import Link from "next/link";
import { Money } from "@/components/ui/money";
import { useEffect, useState } from "react";
import { Coins, Tag, CreditCard, Repeat, Tv, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useAccess } from "@/lib/use-access";
import { SUBSCRIPTION_COLS } from "@/lib/columns";
import { RenewalBar } from "@/components/subscriptions/RenewalBar";
import { approxUsd, cycleLabel, daysUntil, myShare, nextDue, totalsByCurrency, upcoming, type Sub } from "@/lib/subscriptions";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import dynamic from "next/dynamic";
import type { DocTile } from "@/components/documents/DocumentTiles";

/** Below the first screen: loads after the top of Home and holds its space meanwhile. */
const DocumentTiles = dynamic(() => import("@/components/documents/DocumentTiles").then((m) => m.DocumentTiles), {
  ssr: false,
  loading: () => <div className="h-40 animate-pulse rounded-2xl bg-muted/60" aria-hidden="true" data-testid="docs-loading" />,
});
import type { DashboardProject, DashboardRow } from "@/lib/personal/dashboard";

import { BudgetCard } from "@/components/personal/BudgetCard";
import { RecapCard } from "@/components/personal/RecapCard";
import { PricesGlance } from "@/components/personal/PricesGlance";
import { ActiveTrips, HomeProjects } from "@/components/personal/HomeActive";
import { IconTile } from "@/components/ui/icon-tile";
import { EmptyTile, SectionCard } from "@/components/ui/section-card";
import { RemindersCard } from "@/components/reminders/RemindersCard";
import { TrialBanner } from "@/components/personal/TrialBanner";


/** How soon, as the short pill on a row. */
function duePill(days: number): { text: string; cls: string } {
  const text = days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `in ${days} days`;
  if (days <= 3) return { text, cls: "bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-200" };
  if (days <= 7) return { text, cls: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" };
  return { text, cls: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200" };
}

/** Quick doors, only the ones this role has. */
function KeepHandy({ testId }: { testId: string }) {
  const { perms } = useAccess();
  const tile = "press flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl border bg-card px-1.5 py-2 text-center text-xs font-semibold shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:min-h-[56px] md:flex-row md:justify-start md:gap-2.5 md:rounded-xl md:px-3.5 md:py-0 md:text-left md:text-sm md:shadow-none";
  const items = [
    // Scan and Upload already sit at the top of the home page, so the first door here is Quick spend and the receipt door is Add a price
    { href: "/personal/spend", label: "Quick spend", icon: Coins, primary: true, show: perms.has("personal") },
    { href: "/personal/groceries/price-check", label: "Add a price", icon: Tag, primary: false, show: perms.has("personal") },
    { href: "/personal/subscriptions", label: "Add subscription", icon: Repeat, primary: false, show: perms.has("subscriptions") },
    { href: "/personal/loyalty", label: "Loyalty cards", icon: CreditCard, primary: false, show: perms.has("loyalty") },
  ].filter((i) => i.show);
  if (items.length === 0) return null;
  return (
    <section aria-label="Keep handy" data-testid={testId} className="space-y-2">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Keep handy</h2>
      <div className="grid grid-flow-col auto-cols-fr gap-2.5 md:grid-flow-row md:grid-cols-4">
        {items.map((i) => (
          <Link key={i.href + i.label} href={i.href} className={cn(tile, i.primary && "border-primary bg-primary text-primary-foreground hover:bg-primary/90")}>
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl md:h-auto md:w-auto md:rounded-none", i.primary ? "bg-primary-foreground/15 md:bg-transparent" : "bg-primary/10 md:bg-transparent")}>
              <i.icon className={cn("h-5 w-5 shrink-0", !i.primary && "text-primary")} aria-hidden="true" />
            </span>
            <span className="min-w-0 leading-tight md:flex-1 md:text-left">{i.label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** What you pay each month and what is due next. Null while loading or when the role has no subscriptions. */
function SubscriptionsCard({ subs, today, testId }: { subs: Sub[] | null; today: string; testId: string }) {
  if (subs === null) return null;
  const totals = totalsByCurrency(subs, today);
  const usd = approxUsd(totals);
  const next = upcoming(subs, today, 365).slice(0, 3);
  return (
    <SectionCard id={`${testId}-h`} testId={testId} title="Subscriptions" href="/personal/subscriptions" className="space-y-3">
      {subs.length === 0 ? (
        <EmptyTile href="/personal/subscriptions" title="Add a subscription" text="Track what you pay and when it is due" />
      ) : (
        <>
          <div>
            {usd != null ? (
              <p className="text-2xl font-bold tabular-nums"><Money amount={usd} currency="USD" /><span className="text-sm font-medium text-muted-foreground"> / month (USD)</span></p>
            ) : (
              totals.map((t) => <p key={t.currency} className="text-xl font-bold tabular-nums"><Money amount={t.monthly} currency={t.currency} /><span className="text-sm font-medium text-muted-foreground"> / month</span></p>)
            )}
            <p className="text-xs text-muted-foreground">{subs.length === 1 ? "1 active subscription" : `${subs.length} active subscriptions`}</p>
          </div>
          <ul className="divide-y" data-testid={`${testId}-rows`}>
            {next.map((s) => {
              const pill = duePill(daysUntil(s, today));
              return (
                <li key={s.id} className="flex min-h-[52px] items-center gap-2.5 py-1.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{s.name}</span>
                    <span className="block text-xs text-muted-foreground">{formatCurrency(myShare(s), s.currency)} {cycleLabel(s.cycle).toLowerCase()}</span>
                    <RenewalBar s={s} today={today} />
                    <span className="mt-0.5 block text-xs text-muted-foreground">Renews {formatDate(nextDue(s, today))}</span>
                  </span>
                  <span className={cn("shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold", pill.cls)}>{pill.text}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </SectionCard>
  );
}

/** The IPTV service an admin assigned to this account. Nothing when there is none. */
function MyIptv() {
  const { perms, loaded } = useAccess();
  const [n, setN] = useState(0);
  const want = loaded && perms.has("iptv.mine");
  useEffect(() => {
    if (!want) return;
    let alive = true;
    createClient().rpc("my_iptv_subscriptions").then(({ data, error }) => { if (alive) setN(!error && Array.isArray(data) ? data.length : 0); });
    return () => { alive = false; };
  }, [want]);
  if (!want || n === 0) return null;
  return (
    <section aria-labelledby="home-iptv-h" data-testid="home-iptv" className="space-y-2">
      <h2 id="home-iptv-h" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">IPTV</h2>
      <Link href="/my-subscription" className="flex min-h-[72px] items-center gap-3 rounded-2xl border bg-card px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <IconTile tone="subscriptions" className="h-11 w-11"><Tv className="h-5 w-5" /></IconTile>
        <span className="min-w-0 flex-1"><span className="block text-base font-semibold">My IPTV subscription</span><span className="block text-[13px] text-muted-foreground">See your service and when it ends</span></span>
        <ChevronRight className="h-[18px] w-[18px] text-muted-foreground" aria-hidden="true" />
      </Link>
    </section>
  );
}

/**
 * The Personal dashboard: what is worth a daily look, in this order: Keep handy, the month budget, Reminders (only once there is one), the price cards, Active trips and their
 * travel advice, Projects, Documents, Subscriptions, and the IPTV service when an admin assigned one. A section with nothing
 * in it hides itself. Everything is set up in Personal > Organizer; the numbers and exports are in Personal > Reports.
 */
export default function PersonalHome({ rows, projects, today, docs, docTotal, canDocuments }: {
  rows: DashboardRow[];
  projects: DashboardProject[];
  today: string;
  docs: DocTile[];
  docTotal: number;
  canDocuments: boolean;
}) {
  const { perms, loaded } = useAccess();
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const wantSubs = loaded && perms.has("subscriptions");

  useEffect(() => {
    if (!wantSubs) return;
    let alive = true;
    createClient().from("subscriptions").select(SUBSCRIPTION_COLS).eq("status", "active").limit(200).then(({ data, error }) => {
      if (alive) setSubs(error ? null : ((data ?? []) as unknown as Sub[]));
    });
    return () => { alive = false; };
  }, [wantSubs]);

  return (
    <div className="space-y-4">
      <TrialBanner />
      <KeepHandy testId="keep-handy" />
      <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6 lg:space-y-0">
        <div className="min-w-0 space-y-4">
          <RecapCard />
          <BudgetCard />
          <PricesGlance />
          <ActiveTrips rows={rows} projects={projects} today={today} />
          <HomeProjects rows={rows} projects={projects} />
        </div>
        <div className="min-w-0 space-y-4">
          <RemindersCard />
          <SubscriptionsCard subs={subs} today={today} testId="subs-card" />
          {canDocuments && <DocumentTiles tiles={docs} total={docTotal} idPrefix="personal-docs" />}
          <MyIptv />
        </div>
      </div>
    </div>
  );
}
