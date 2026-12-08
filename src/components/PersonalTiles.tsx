import Link from "next/link";
import { ChevronRight, Hammer, Home, Plane, ShoppingCart } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { Card } from "@/components/ui/card";
import { Money } from "@/components/ui/money";
import { toneStyle, type IconTone } from "@/lib/icon-tones";
import type { PersonalSummary } from "@/lib/personal/summary";

/** Personal spending at a glance, shown under the active trips on the dashboard. */
export function PersonalTiles({ summary, currency = "USD" }: { summary: PersonalSummary; currency?: string }) {
  const tiles: { href: string; label: string; icon: typeof ShoppingCart; tone: IconTone; amount: number; currency: string; sub: string }[] = [
    {
      href: "/personal/groceries",
      label: "Groceries",
      icon: ShoppingCart,
      tone: "groceries",
      amount: summary.grocery?.total ?? 0, currency: summary.grocery?.currency ?? currency,
      sub: summary.grocery ? `This month · ${summary.grocery.count} receipt${summary.grocery.count !== 1 ? "s" : ""}` : "Nothing this month yet",
    },
    {
      href: "/personal/projects",
      label: "Projects",
      icon: Hammer,
      tone: "projects",
      amount: summary.projects.spent, currency,
      sub: `${summary.projects.count} active project${summary.projects.count !== 1 ? "s" : ""}`,
    },
    {
      href: "/personal/travel",
      label: "Personal Travel",
      icon: Plane,
      tone: "travel",
      amount: summary.trips.spent, currency,
      sub: `${summary.trips.count} active trip${summary.trips.count !== 1 ? "s" : ""}`,
    },
  ];

  return (
    <section aria-label="Personal" className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><IconTile tone="home" className="h-8 w-8 !rounded-[10px]"><Home className="h-[17px] w-[17px]" /></IconTile>Personal</h2>
      <div className="grid grid-cols-3 gap-2 sm:gap-3 md:gap-4">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="group block focus-visible:outline-none">
            <Card className="h-full p-3 transition-shadow group-hover:shadow-md group-focus-visible:ring-2 group-focus-visible:ring-primary sm:p-5">
              <div className="flex items-center justify-between">
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground sm:gap-2 sm:text-sm">
                  <t.icon style={toneStyle(t.tone)} className="tone-ink hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
                  <span className="sm:truncate">{t.label}</span>
                </span>
                <ChevronRight className="hidden h-4 w-4 text-muted-foreground sm:block" aria-hidden="true" />
              </div>
              <p className="mt-2 truncate text-base font-bold min-[400px]:text-lg sm:text-3xl"><Money amount={t.amount} currency={t.currency} /></p>
              <p className="mt-1 text-[11px] leading-tight text-muted-foreground sm:text-xs">{t.sub}</p>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
}
