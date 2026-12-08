import Link from "next/link";
import { Bell, Check, ChevronRight, FileText, IdCard } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { cn } from "@/lib/utils";
import type { EntryStatus } from "@/lib/entry-card";

const TONE = {
  red: { box: "border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30", text: "text-red-700 dark:text-red-300", icon: Bell },
  amber: { box: "border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30", text: "text-amber-700 dark:text-amber-300", icon: FileText },
  green: { box: "border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/30", text: "text-emerald-700 dark:text-emerald-300", icon: Check },
} as const;

/** The Aruba re-entry card on a trip that ends with a flight home: green when done, amber while there is time, red from 2 days before the flight. */
export function EntryCardTile({ tripId, status, flightText }: { tripId: string; status: EntryStatus; flightText: string }) {
  const t = TONE[status.state];
  const Icon = t.icon;
  return (
    <div data-testid="entry-card-tile" data-state={status.state}>
      <SetupCard icon={IdCard} title="Entry card" help="Answers for the Aruba arrival card, ready to copy" end={<HeaderChip>{status.label}</HeaderChip>} bodyClassName="space-y-3 p-4">
        <div className={`flex items-center gap-3 rounded-xl border p-3 ${t.box}`}>
          <Icon className={`h-5 w-5 shrink-0 ${t.text}`} aria-hidden />
          <div className="min-w-0 flex-1">
            <h3 className={`text-[15px] font-bold ${t.text}`}>{status.title}</h3>
            <p className="text-sm text-muted-foreground">{status.sub}</p>
          </div>
        </div>
        {status.state !== "green" && (
          <ul className="space-y-1 text-sm">
            {status.missing.length === 0 ? <li className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-600" aria-hidden /> Your details are saved</li> : <li className="flex items-start gap-2 text-red-700 dark:text-red-300">Missing: {status.missing.join(", ")}</li>}
            <li className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-600" aria-hidden /> {flightText}</li>
          </ul>
        )}
        <Link href={`/trips/${tripId}/entry-card`} className={cn(buttonVariants({ size: "xl" }), "w-full gap-2 text-sm")}>
          {status.state === "green" ? "See my card answers" : "Get my card answers"} <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </SetupCard>
    </div>
  );
}
