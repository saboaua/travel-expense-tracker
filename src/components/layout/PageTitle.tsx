import type { LucideIcon } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { PageHeader } from "@/components/ui/page-header";
import type { IconTone } from "@/lib/icon-tones";

/** The page title of the app pages, the same as the Fixed costs one: an icon tile in the feature's color, the title, one plain line, status chips and the main action on the right. */
export function PageTitle({ title, sub, icon: Icon, tone, chips, actions, as }: { title: React.ReactNode; sub?: React.ReactNode; icon: LucideIcon; tone: IconTone; chips?: React.ReactNode; actions?: React.ReactNode; as?: "h1" | "h2" }) {
  const right = chips || actions ? <>{chips ? <div className="flex flex-wrap items-center gap-2">{chips}</div> : null}{actions}</> : undefined;
  return <PageHeader plain as={as} title={title} description={sub} icon={<IconTile tone={tone} className="h-11 w-11"><Icon className="h-[22px] w-[22px]" /></IconTile>} actions={right} />;
}
