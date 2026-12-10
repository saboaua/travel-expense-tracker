import Link from "next/link";
import { Plus, type LucideIcon } from "lucide-react";
import { SetupCard, HeaderChip } from "@/components/ui/setup-card";

/** The one look for a list section on Home: a SetupCard (light header with icon, title, help and See all on the right), rows below. */
export const seeAllClass = "inline-flex min-h-11 shrink-0 items-center rounded-lg px-2 text-sm font-semibold text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

export function SectionCard({ id, testId, title, icon, help, href, seeAll = "See all", seeAllTestId, className, children }: {
  /** Heading id; the section is labelled by it */
  id: string;
  testId?: string;
  title: string;
  icon: LucideIcon;
  /** One line under the title */
  help?: string;
  /** Where "See all" goes; without it the header stands alone */
  href?: string;
  seeAll?: string;
  seeAllTestId?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <SetupCard icon={icon} title={title} help={help} headingId={id} data-testid={testId} className={className} bodyClassName="space-y-0 px-4 py-2"
      end={href ? <Link href={href} data-testid={seeAllTestId} className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><HeaderChip>{seeAll}</HeaderChip></Link> : undefined}>
      {children}
    </SetupCard>
  );
}

/** What an empty section shows: one short dashed row with an Add action, the same everywhere. */
export function EmptyTile({ href, title, text }: { href: string; title: string; text: string }) {
  return (
    <Link href={href} className="my-2 flex min-h-14 items-center gap-3 rounded-xl border-2 border-dashed px-3 py-2 text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-foreground">{title}</span><span className="block truncate text-xs">{text}</span></span>
      <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-primary"><Plus className="h-4 w-4" aria-hidden="true" />Add</span>
    </Link>
  );
}
