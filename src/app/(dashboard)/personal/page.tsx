"use client";

import { PageShell } from "@/components/layout/PageShell";
import { shiftMonth } from "@/lib/personal/utilities";
import { PageHeader } from "@/components/ui/page-header";
import { useEffect, useState } from "react";
import { useReceiptTypes } from "@/lib/use-receipt-types";
import { useTileColors } from "@/lib/use-tile-colors";
import { TILE_IDS, type TileId } from "@/lib/tile-colors";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { SetupCard, HeaderChip } from "@/components/ui/setup-card";
import { IconTile } from "@/components/ui/icon-tile";
import type { IconTone } from "@/lib/icon-tones";
import { Fuel, PiggyBank, ShoppingCart, Hammer, Home, Plane, ChevronRight, FolderOpen, CreditCard, TrendingUp, Repeat, Coins, Zap, Landmark, Mail, Plus, Send, Wallet, ShoppingBag, Tag, BellRing, Search, Clock, ListChecks, Bot, RefreshCw } from "lucide-react";
import { PersonalTabs } from "@/components/layout/PersonalTabs";
import { useAccess } from "@/lib/use-access";
import { useSharing } from "@/lib/use-sharing";
import { summarizePersonal } from "@/lib/personal/summary";
import { houseSpends, quickSpends, summarizeSpends, type SpendRow } from "@/lib/personal/quick-spend";
import { convert, convertedCount, dominantCurrency, round2, type BudgetCurrency } from "@/lib/personal/money";
import { fetchLinkedSpends, withLinkedTotals } from "@/lib/offline-personal";
import { formatCurrency, todayISO } from "@/lib/utils";
import { SUBSCRIPTION_COLS, withColumnFallback3 } from "@/lib/columns";
import { onlySpending } from "@/lib/personal/price-notes";
import { fetchSavings } from "@/lib/personal/savings-data";
import { savingsSummary } from "@/lib/personal/savings";
import { fuelSummary, type FuelRow } from "@/lib/personal/fuel";
import { buildComingUp, type ComingUpItem } from "@/lib/personal/coming-up";

type Stats = ReturnType<typeof summarizePersonal> & { shopping: ReturnType<typeof summarizePersonal>["grocery"]; documents: number | null; cards: number | null; spends: ReturnType<typeof summarizeSpends>; utilities: { total: number; count: number } | null; currency: BudgetCurrency; converted: number; house: { total: number; count: number } | null; savings: ReturnType<typeof savingsSummary> };

const tileIdOf = (href: string): string | null => { const id = href === "/personal/groceries/prices" ? "prices" : href.split("/")[2]; return (TILE_IDS as readonly string[]).includes(id) ? id : null; };

export default function PersonalHubPage() {
  const [enabled, setEnabled] = useState(true);
  const { types: myTypes } = useReceiptTypes();
  const { colorOf } = useTileColors();
  const [stats, setStats] = useState<Stats | null>(null);
  const [reminderCount, setReminderCount] = useState<number | null>(null);
  // Open reminders: its own small lookup, so a missing reminders table never breaks the rest of this page
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await createClient().from("reminders").select("id", { count: "exact", head: true }).is("done_at", null);
        if (live && !r.error) setReminderCount(r.count ?? 0);
      } catch { /* offline or not set up: the row just has no count */ }
    })();
    return () => { live = false; };
  }, []);
  const { perms, loaded } = useAccess();
  const [comingUp, setComingUp] = useState<ComingUpItem[] | null>(null);
  // This month's fuel fill-ups (null when the table is not there yet)
  const [fuel, setFuel] = useState<ReturnType<typeof fuelSummary> | null | undefined>(undefined);
  useEffect(() => {
    const monthStart = `${todayISO().slice(0, 7)}-01`;
    createClient().from("fuel_fillups").select("id, fill_date, unit, quantity, price_per_unit, amount, currency, amount_usd, station").gte("fill_date", monthStart).limit(500).then(({ data, error }) => setFuel(error ? null : fuelSummary((data ?? []) as unknown as FuelRow[], "AWG", "L")), () => setFuel(null));
  }, []);
  // Cards partners share with me, shown on the right of the Loyalty cards tile (the left side is my own cards)
  const { overview } = useSharing();
  const [sharedCards, setSharedCards] = useState<number | null>(null);
  const sharingLive = !!overview && overview.available && overview.enabled;
  useEffect(() => {
    if (!sharingLive) return setSharedCards(null);
    let alive = true;
    fetch("/api/sharing/loyalty", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { cards: [] }))
      .then((d: { cards?: unknown[] }) => { if (alive) setSharedCards(Array.isArray(d.cards) ? d.cards.length : 0); })
      .catch(() => { if (alive) setSharedCards(null); });
    return () => { alive = false; };
  }, [sharingLive, overview]);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: flag } = await supabase.from("app_settings").select("personal_enabled").eq("id", 1).single();
      if (flag && flag.personal_enabled === false) return setEnabled(false);

      const monthStart = `${todayISO().slice(0, 7)}-01`;
      const nextMonthStart = shiftMonth(monthStart, 1);
      const [g, p, d, l, q, lk, u, sv] = await Promise.all([
        withColumnFallback3((cols) => supabase.from("grocery_receipts").select(cols).gte("purchase_date", monthStart), "total, currency, prices_only, area", "total, currency, prices_only", "total, currency").then((r) => onlySpending<{ total: number; currency: string; area?: string | null }>(r)),
        supabase.from("personal_projects").select("id, kind, status, personal_expenses(amount_usd)").eq("status", "active"),
        supabase.from("travel_documents").select("id", { count: "exact", head: true }),
        supabase.from("loyalty_cards").select("id", { count: "exact", head: true }),
        supabase.from("personal_spends").select("id, merchant, amount, currency, amount_usd, category, expense_date, project_id, house_area").gte("expense_date", monthStart).limit(2000),
        fetchLinkedSpends(supabase),
        supabase.from("utility_bills").select("amount_usd").gte("paid_on", monthStart).lt("paid_on", nextMonthStart).limit(200),
        fetchSavings(supabase),
      ]);
      // One currency for the whole page: AWG or USD, whichever the month's receipts and spends use more
      const spendRows = (q.error ? [] : q.data ?? []) as unknown as SpendRow[];
      const money = [...((g.data ?? []) as { currency: string }[]), ...spendRows];
      const cur = dominantCurrency(money);
      const toCur = (usd: number) => round2(convert(usd, "USD", cur) ?? usd);
      const savings = sv.failed ? null : savingsSummary(sv.plans, sv.events, todayISO(), cur);
      const houseRows = houseSpends(spendRows, todayISO().slice(0, 7));
      const house = q.error ? null : { count: houseRows.length, total: round2(houseRows.reduce((t, r) => t + (convert(Number(r.amount), r.currency, cur, r.amount_usd == null ? null : Number(r.amount_usd)) ?? 0), 0)) };
      setStats({ shopping: summarizePersonal((g.data ?? []).filter((x: { area?: string | null }) => x.area === "shopping"), [], cur).grocery, ...summarizePersonal((g.data ?? []).filter((x: { area?: string | null }) => x.area !== "shopping" && x.area !== "other"), withLinkedTotals((p.data ?? []) as { id?: string; personal_expenses?: { amount_usd: number | string | null }[] | null }[], lk) as never, cur), documents: d.error ? null : d.count ?? 0, cards: l.error ? null : l.count ?? 0, spends: q.error ? null : summarizeSpends(quickSpends(q.data as unknown as SpendRow[]), cur), utilities: u.error ? null : { total: toCur((u.data ?? []).reduce((t, r) => t + (Number((r as { amount_usd: number | string | null }).amount_usd) || 0), 0)), count: (u.data ?? []).length }, savings, currency: cur, converted: convertedCount(money, cur), house });
    })();
  }, []);

  // "Coming up" (desktop side panel): the soonest few payments, IPTV clients ending and trips; each part only for people who may see it
  useEffect(() => {
    if (!loaded) return;
    let alive = true;
    const supabase = createClient();
    (async () => {
      const today = todayISO();
      const wantSubs = perms.has("subscriptions"), wantIptv = perms.has("iptv.manage"), wantTrips = perms.has("trips");
      const [subs, clients, customers, trips] = await Promise.all([
        wantSubs ? supabase.from("subscriptions").select(SUBSCRIPTION_COLS).eq("status", "active").limit(200) : null,
        wantIptv ? supabase.from("iptv_clients").select("id, customer_id, plan, expire_date").limit(500) : null,
        wantIptv ? supabase.from("iptv_customers").select("id, name").limit(500) : null,
        wantTrips ? supabase.from("trips").select("id, name, start_date").eq("status", "active").gte("start_date", today).order("start_date").limit(10) : null,
      ]);
      if (!alive) return;
      const names: Record<string, string> = {};
      for (const c of (customers?.data ?? []) as { id: string; name: string }[]) names[c.id] = c.name;
      setComingUp(buildComingUp({
        subs: ((subs?.data ?? []) as unknown as Parameters<typeof buildComingUp>[0]["subs"]),
        clients: (clients?.data ?? []) as never,
        customerNames: names,
        trips: (trips?.data ?? []) as never,
      }, today));
    })().catch(() => { if (alive) setComingUp([]); });
    return () => { alive = false; };
  }, [loaded, perms]);

  if (!enabled) return <div className="p-8 text-sm text-muted-foreground">The Personal section is turned off by your administrator.</div>;

  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const grocery = stats?.grocery ?? null;
  const rowTiles: { href: string; title: string; icon: typeof ShoppingCart; tone: IconTone; text: string; strong: boolean }[] = [
    { href: "/personal/spend", title: "Quick spend", icon: Coins, tone: "spend", strong: !!stats?.spends,
      text: !stats ? "\u00a0" : stats.spends ? `${formatCurrency(stats.spends.total, stats.spends.currency)} this month \u00b7 ${plural(stats.spends.count, "spend")}` : "Coffee, street food, anything with no receipt" },
    { href: "/personal/fuel", title: "Fuel", icon: Fuel, tone: "projects", strong: !!fuel,
      text: fuel === undefined ? "\u00a0" : fuel ? `${formatCurrency(fuel.total, fuel.currency)} this month \u00b7 ${plural(fuel.count, "fill-up")}` : "What you spend each time you fill the tank" },
    { href: "/personal/house", title: "House & repairs", icon: Home, tone: "house", strong: !!stats?.house?.count,
      text: !stats ? "\u00a0" : stats.house?.count ? `${formatCurrency(stats.house.total, stats.currency)} this month \u00b7 ${plural(stats.house.count, "item")}` : "Repairs and fixes for the house" },
    { href: "/personal/savings", title: "Savings", icon: PiggyBank, tone: "savings", strong: !!stats?.savings,
      text: !stats ? "\u00a0" : stats.savings ? `${formatCurrency(stats.savings.saved, stats.savings.currency)} saved \u00b7 ${formatCurrency(stats.savings.monthly, stats.savings.currency)} a month` : "Put money aside every month" },
    { href: "/personal/utilities", title: "Utilities", icon: Zap, tone: "utilities", strong: !!stats?.utilities?.count,
      text: !stats ? "\u00a0" : stats.utilities?.count ? `${formatCurrency(stats.utilities.total, stats.currency)} paid this month \u00b7 ${plural(stats.utilities.count, "bill")}` : "Water, electricity, phone and more" },
    { href: "/personal/projects", title: "Projects", icon: Hammer, tone: "projects", strong: !!stats && stats.projects.count > 0,
      text: !stats ? "\u00a0" : stats.projects.count > 0 ? `${stats.projects.count} active \u00b7 ${formatCurrency(stats.projects.spent, stats.currency)} spent` : "No active projects \u00b7 tap to start one" },
    { href: "/personal/travel", title: "Personal Travel", icon: Plane, tone: "travel", strong: !!stats && stats.trips.count > 0,
      text: !stats ? "\u00a0" : stats.trips.count > 0 ? `${stats.trips.count} active \u00b7 ${formatCurrency(stats.trips.spent, stats.currency)} spent` : "No active trips \u00b7 tap to start one" },
  ];
  type Row = { href: string; title: string; icon: typeof ShoppingCart; tone: IconTone; color?: string; text: string; strong?: boolean; add?: { href: string; label: string; aria?: string }; right?: string; testId?: string };
  const money: Row[] = [
    { href: "/personal/budget", title: "Monthly budget", icon: Wallet, tone: "spend", text: "Set or change what you plan to spend each month" },
    { href: "/personal/fixed", title: "Fixed costs", icon: Landmark, tone: "fixed", text: "Loans, insurance, credit card and more, every month" },
    { href: "/personal/groceries", title: "Groceries", icon: ShoppingCart, tone: "groceries", strong: !!grocery,
      text: !stats ? "\u00a0" : grocery ? `${formatCurrency(grocery.total, grocery.currency)} this month \u00b7 ${plural(grocery.count, "receipt")}` : "Receipts and item prices", add: { href: "/personal/groceries/new", label: "Scan", aria: "Scan receipt" } },
    { href: "/personal/shopping", title: "Shopping", icon: ShoppingBag, tone: "projects", strong: !!stats?.shopping, testId: "shopping-tile",
      text: !stats ? "\u00a0" : stats.shopping ? `${formatCurrency(stats.shopping.total, stats.shopping.currency)} this month \u00b7 ${plural(stats.shopping.count, "receipt")}` : "Clothes, electronics, home and other stores", add: { href: "/personal/shopping/new", label: "Scan", aria: "Scan shopping receipt" } },
    { href: "/personal/types", title: "Other", icon: Tag, tone: "projects", testId: "types-tile", text: myTypes.length ? `${myTypes.slice(0, 3).map((t) => t.name).join(", ")}${myTypes.length > 3 ? ` and ${myTypes.length - 3} more` : ""}` : "Your own kinds of receipt: food, personal care, health, pets" },
    { href: "/personal/find", title: "All receipts", icon: Search, tone: "projects", testId: "find-tile", text: "What you added each day, and search by store or item" },
    { href: "/personal/groceries/prices", title: "Price tracker", icon: TrendingUp, tone: "groceries", text: "Compare what the same item costs in different stores" },
    ...rowTiles.filter((t) => t.href === "/personal/spend" || t.href === "/personal/fuel" || t.href === "/personal/savings" || t.href === "/personal/utilities" || t.href === "/personal/house"),
  ];
  const reminderRows: Row[] = [
    { href: "/personal/reminders", title: "Reminders", icon: BellRing, tone: "notifications", testId: "reminders-tile", text: reminderCount == null ? "Things to remember, with an alert" : reminderCount > 0 ? `${plural(reminderCount, "open reminder")}` : "Things to remember, with an alert", strong: !!reminderCount, add: { href: "/personal/reminders/new", label: "Add", aria: "Add reminder" } },
  ];
  const track: Row[] = [
    ...(perms.has("subscriptions") ? [{ href: "/personal/subscriptions", title: "Subscriptions", icon: Repeat, tone: "subscriptions" as const, text: "Track what you pay and what is due", add: { href: "/personal/subscriptions", label: "Add" } }] : []),
    ...rowTiles.filter((t) => t.href === "/personal/projects").map((t) => ({ ...t, add: { href: "/personal/projects/new", label: "Add" } })),
    ...rowTiles.filter((t) => t.href === "/personal/travel").map((t) => ({ ...t, add: { href: "/personal/travel/new", label: "Add" } })),
    ...(perms.has("loyalty") ? [{ href: "/personal/loyalty", title: "Loyalty cards", icon: CreditCard, tone: "loyalty" as const, text: stats?.cards != null ? plural(stats.cards, "card") : "\u00a0", right: sharedCards != null && sharedCards > 0 ? `${sharedCards} shared` : "", add: { href: "/personal/loyalty", label: "Add" } }] : []),
    ...(perms.has("documents") ? [{ href: "/documents", title: "Documents", icon: FolderOpen, tone: "documents" as const, text: stats?.documents != null ? plural(stats.documents, "document") : "\u00a0", add: { href: "/documents", label: "Add" } }] : []),
  ];
  const auto: Row[] = [
    { href: "/personal/email", title: "Email inbox", icon: Mail, tone: "utilities", text: "Bills and online orders from your inbox (Pro)" },
    { href: "/profile#telegram", title: "Telegram", icon: Send, tone: "notifications", text: "Reminders, and saving by chat (Pro)" },
  ];

  const GROUP_META: Record<string, { icon: typeof Wallet; help: string }> = {
    "org-money": { icon: Wallet, help: "Spending, budget and bills" },
    "org-track": { icon: ListChecks, help: "Things you keep an eye on" },
    "org-reminders": { icon: BellRing, help: "Alerts at the right time" },
    "org-auto": { icon: Bot, help: "Added for you from email and chat" },
  };
  const group = (name: string, rows: Row[], id: string) => rows.length === 0 ? null : (
    <SetupCard icon={GROUP_META[id].icon} title={name} help={GROUP_META[id].help} end={<HeaderChip>{plural(rows.length, "item")}</HeaderChip>} data-testid={id} bodyClassName="space-y-0 px-4 py-1 md:px-5">
        <ul className="divide-y">
          {rows.map((t) => (
            <li key={t.href + t.title} className="flex items-center gap-2">
              <Link href={t.href} data-testid={t.testId} className="group flex min-h-[64px] min-w-0 flex-1 items-center gap-3 py-2.5">
                <IconTile tone={t.tone} color={(tileIdOf(t.href) && colorOf(tileIdOf(t.href) as TileId)) || undefined} className="h-11 w-11"><t.icon className="h-[22px] w-[22px]" /></IconTile>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-snug">{t.title}</span>
                  <span className={`block text-[13px] ${t.strong ? "font-medium" : "text-muted-foreground"}`}>
                    {t.text}
                    {t.right ? <> {"\u00b7"} <span className="font-semibold text-primary" data-testid="tile-shared">{t.right}</span></> : null}
                  </span>
                </span>
                {!t.add && <ChevronRight className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />}
              </Link>
              {t.add && <Link href={t.add.href} aria-label={t.add.aria ?? `${t.add.label} ${t.title.toLowerCase()}`} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border bg-card px-3 text-[13px] font-bold text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><Plus className="h-3.5 w-3.5" aria-hidden="true" />{t.add.label}</Link>}
            </li>
          ))}
        </ul>
    </SetupCard>
  );

  return (
    <PageShell size="wide" className="space-y-4">
      <PageHeader plain icon={<IconTile tone="home" className="h-11 w-11"><Home className="h-[22px] w-[22px]" /></IconTile>} title="Personal" description="Set up everything here. Your dashboard shows what you add." />
      <PersonalTabs />
      <h2 className="sr-only">Organizer</h2>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2" data-testid="organizer-note">
        <span className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs font-semibold tabular-nums shadow-sm" data-testid="hub-currency-note" title="Amounts in the other currency are shown at this fixed rate">
          <RefreshCw className="h-3.5 w-3.5 text-primary" aria-hidden="true" />1 USD = 1.79 AWG
        </span>
        <span className="text-xs text-muted-foreground">Auto-synced to Dashboard</span>
      </div>

      {/* Money and Coming up start on the same line and are the same height; the other lists follow in the same column. */}
      <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-stretch lg:gap-x-8 lg:gap-y-4 lg:space-y-0">
        <div className="min-w-0 [&>section]:h-full">{group("Money", money, "org-money")}</div>

        {/* Desktop only: what is coming up soonest. Phones and tablets keep the page as it is. */}
        <aside className="hidden lg:flex lg:flex-col lg:gap-3" aria-label="Coming up" data-testid="coming-up">
          <SetupCard icon={Clock} title="Coming up" help="The next few weeks" className="flex flex-1 flex-col" bodyClassName="flex-1 space-y-0 px-5 py-1">
            {comingUp === null ? (
              <p className="py-5 text-sm text-muted-foreground">&nbsp;</p>
            ) : comingUp.length === 0 ? (
              <p className="py-5 text-sm text-muted-foreground">Nothing in the next few weeks.</p>
            ) : (
              <ul className="divide-y">
                {comingUp.map((i) => (
                  <li key={i.key}>
                    <Link href={i.href} className="flex min-h-11 items-center gap-3 py-4 hover:opacity-80">
                      <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{i.title}</span><span className="block truncate text-[13px] text-muted-foreground">{i.subtitle}</span></span>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${i.tone === "red" ? "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200" : i.tone === "amber" ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-muted text-muted-foreground"}`}>{i.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SetupCard>
          <p className="text-[13px] leading-relaxed text-muted-foreground">The soonest few payments, IPTV clients ending (admins) and trips.</p>
        </aside>

        <div className="min-w-0 space-y-4 lg:col-start-1">
          {group("Things you track", track, "org-track")}
          {group("Reminders", reminderRows, "org-reminders")}
          {group("Automatic", auto, "org-auto")}
        </div>
      </div>
    </PageShell>
  );
}
