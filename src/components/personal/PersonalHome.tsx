"use client";

import Link from "next/link";
import { Money } from "@/components/ui/money";
import { useEffect, useState } from "react";
import { Coins, Tag, CreditCard, Repeat, Tv, UserCheck, type LucideIcon } from "lucide-react";
import { toneStyle, type IconTone } from "@/lib/icon-tones";
import { createClient } from "@/lib/supabase/client";
import { useAccess } from "@/lib/use-access";
import { SUBSCRIPTION_COLS } from "@/lib/columns";
import { RenewalBar } from "@/components/subscriptions/RenewalBar";
import { approxUsd, cycleLabel, daysUntil, myShare, nextDue, totalsByCurrency, upcoming, type Sub } from "@/lib/subscriptions";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { cleanCustomerView, daysLeft, providerLabel, type CustomerView, type SubView } from "@/lib/iptv";
import { IptvSheet } from "@/components/iptv/IptvSheet";
import dynamic from "next/dynamic";
import type { DocTile } from "@/components/documents/DocumentTiles";

/** Below the first screen: loads after the top of Home and holds its space meanwhile. */
const DocumentTiles = dynamic(() => import("@/components/documents/DocumentTiles").then((m) => m.DocumentTiles), {
  ssr: false,
  loading: () => <div className="h-40 animate-pulse rounded-2xl bg-muted/60" aria-hidden="true" data-testid="docs-loading" />,
});
import type { DashboardProject, DashboardRow } from "@/lib/personal/dashboard";

import { BudgetCard } from "@/components/personal/BudgetCard";
import { CreditCardCard } from "@/components/personal/CreditCardCard";
import { HolidayCard } from "@/components/holidays/HolidayCard";
import { DuePaymentsCard } from "@/components/personal/DuePaymentsCard";
import { RecapCard } from "@/components/personal/RecapCard";
import { PricesGlance } from "@/components/personal/PricesGlance";
import { ActiveTrips, HomeProjects } from "@/components/personal/HomeActive";
import { IconTile } from "@/components/ui/icon-tile";
import { EmptyTile } from "@/components/ui/section-card";
import { SetupCard, HeaderChip } from "@/components/ui/setup-card";
import { Button } from "@/components/ui/button";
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
  const tile = "press flex min-h-[92px] min-w-0 flex-col items-center justify-center gap-2 rounded-2xl border px-1 py-2.5 text-center text-[11.5px] font-semibold leading-tight shadow-sm transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:min-h-[64px] md:flex-row md:justify-start md:gap-2.5 md:px-3 md:text-left md:text-[13px]";
  const items = [
    // Scan and Upload already sit at the top of the home page, so the first door here is Quick spend and the receipt door is Add a price
    { href: "/personal/spend", label: "Quick spend", icon: Coins, tone: "home", show: perms.has("personal") },
    { href: "/personal/groceries/price-check", label: "Add a price", icon: Tag, tone: "spend", show: perms.has("personal") },
    { href: "/personal/subscriptions", label: "Add subscription", icon: Repeat, tone: "house", show: perms.has("subscriptions") },
    { href: "/personal/loyalty", label: "Loyalty cards", icon: CreditCard, tone: "travel", show: perms.has("loyalty") },
  ] as { href: string; label: string; icon: LucideIcon; tone: IconTone; show: boolean }[];
  const shown = items.filter((i) => i.show);
  if (shown.length === 0) return null;
  return (
    <section aria-label="Keep handy" data-testid={testId} className="space-y-2">
      <h2 className="text-[15px] font-bold">Keep handy</h2>
      <div className="grid grid-flow-col auto-cols-fr gap-2.5 md:grid-flow-row md:grid-cols-4">
        {shown.map((i) => (
          <Link key={i.href + i.label} href={i.href} className={tile}
            style={{ ...toneStyle(i.tone), background: "color-mix(in srgb, var(--tone) 9%, transparent)", borderColor: "color-mix(in srgb, var(--tone) 24%, transparent)" }}>
            <IconTile tone={i.tone} className="h-9 w-9 rounded-xl"><i.icon className="h-5 w-5" /></IconTile>
            <span className="min-w-0 md:flex-1">{i.label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

type IptvRow = { sub: SubView; owner: string; contact: string | null };

/** The IPTV an admin (the provider) assigned to this account, one row per subscription. Not part of the person's own subscriptions or total. */
function ProviderGroup({ rows, today }: { rows: IptvRow[]; today: string }) {
  const [open, setOpen] = useState<IptvRow | null>(null);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-1.5" data-testid="iptv-group">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="iptv-group-label"><UserCheck className="h-3.5 w-3.5" aria-hidden="true" />{providerLabel(rows[0].owner)}</p>
      {rows.map((r, i) => {
        const days = daysLeft(r.sub.expire_date, today);
        const pill = days < 0 ? { text: "Ended", cls: "bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-200" } : duePill(days);
        return (
          <Button key={i} type="button" variant="ghost" onClick={() => setOpen(r)} data-testid="iptv-row" className="h-auto min-h-[56px] w-full justify-start gap-2.5 whitespace-normal rounded-xl bg-primary/5 px-2.5 py-1.5 text-left font-normal hover:bg-primary/10 md:h-auto">
            <IconTile tone="subscriptions" className="h-9 w-9"><Tv className="h-[18px] w-[18px]" /></IconTile>
            <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">IPTV · {r.sub.plan}</span><span className="block text-xs text-muted-foreground">{days < 0 ? "Ended" : "Ends"} {formatDate(r.sub.expire_date)}</span></span>
            <span className={cn("shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold", pill.cls)}>{pill.text}</span>
          </Button>
        );
      })}
      {open && <IptvSheet sub={open.sub} owner={open.owner} contact={open.contact} today={today} onClose={() => setOpen(null)} />}
    </div>
  );
}

/**
 * What you pay each month and what is due next, then the IPTV your provider gave you in its own group. `subs` is null while loading or
 * when the role has no subscriptions; the card still shows for someone who only has IPTV.
 */
function SubscriptionsCard({ subs, iptv, today, testId }: { subs: Sub[] | null; iptv: IptvRow[]; today: string; testId: string }) {
  if (subs === null && iptv.length === 0) return null;
  const own = subs ?? [];
  const totals = totalsByCurrency(own, today);
  const usd = approxUsd(totals);
  const next = upcoming(own, today, 365).slice(0, 3);
  return (
    <SetupCard icon={Repeat} title="Subscriptions" help="What you pay and what is due" data-testid={testId} end={subs === null ? undefined : <Link href="/personal/subscriptions"><HeaderChip>See all</HeaderChip></Link>}>
      {subs !== null && own.length === 0 && iptv.length === 0 ? (
        <EmptyTile href="/personal/subscriptions" title="Add a subscription" text="Track what you pay and when it is due" />
      ) : (
        <>
          {own.length > 0 && (
            <>
              <div>
                {usd != null ? (
                  <p className="text-2xl font-bold tabular-nums"><Money amount={usd} currency="USD" /><span className="text-sm font-medium text-muted-foreground"> / month (USD)</span></p>
                ) : (
                  totals.map((t) => <p key={t.currency} className="text-xl font-bold tabular-nums"><Money amount={t.monthly} currency={t.currency} /><span className="text-sm font-medium text-muted-foreground"> / month</span></p>)
                )}
                <p className="text-xs text-muted-foreground">{own.length === 1 ? "1 active subscription" : `${own.length} active subscriptions`}{iptv.length > 0 ? " you pay for" : ""}</p>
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
          {subs !== null && own.length === 0 && <p className="text-sm text-muted-foreground">No subscriptions of your own yet.</p>}
          <ProviderGroup rows={iptv} today={today} />
        </>
      )}
    </SetupCard>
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
  // IPTV the person's provider assigned to their email: shown as its own group in the Subscriptions card
  const [iptv, setIptv] = useState<IptvRow[]>([]);
  const wantIptv = loaded && perms.has("iptv.mine");
  useEffect(() => {
    if (!wantIptv) { setIptv([]); return; }
    let alive = true;
    createClient().rpc("my_iptv_subscriptions").then(({ data, error }) => {
      if (!alive) return;
      const views = !error && Array.isArray(data) ? data.map(cleanCustomerView).filter((v): v is CustomerView => !!v) : [];
      setIptv(views.flatMap((v) => v.subscriptions.map((sub) => ({ sub, owner: v.owner_name, contact: v.owner_contact }))));
    });
    return () => { alive = false; };
  }, [wantIptv]);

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
      <HolidayCard />
      <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6 lg:space-y-0">
        <div className="min-w-0 space-y-4">
          <RecapCard />
          <BudgetCard />
          <CreditCardCard />
          <DuePaymentsCard subs={subs} />
          <PricesGlance />
          <ActiveTrips rows={rows} projects={projects} today={today} />
          <HomeProjects rows={rows} projects={projects} />
        </div>
        <div className="min-w-0 space-y-4">
          <RemindersCard />
          <SubscriptionsCard subs={subs} iptv={iptv} today={today} testId="subs-card" />
          {canDocuments && <DocumentTiles tiles={docs} total={docTotal} idPrefix="personal-docs" />}
        </div>
      </div>
    </div>
  );
}
