import type { LucideIcon } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { PageHeader } from "@/components/ui/page-header";
import type { IconTone } from "@/lib/icon-tones";

/** The title row of every admin page: the feature's icon tile, the title, one plain line, and the status chips on the right (below on a phone). */
export function AdminTitle({ title, sub, icon: Icon, tone = "admin", chips, action }: { title: string; sub: React.ReactNode; icon: LucideIcon; tone?: IconTone; chips?: React.ReactNode; /** The page's main button, after the chips */ action?: React.ReactNode }) {
  return <PageHeader plain title={title} description={sub} icon={<IconTile tone={tone} className="h-11 w-11"><Icon className="h-[22px] w-[22px]" /></IconTile>} actions={chips || action ? <div className="flex flex-wrap items-center gap-2 max-sm:w-full">{chips}{action}</div> : undefined} />;
}
