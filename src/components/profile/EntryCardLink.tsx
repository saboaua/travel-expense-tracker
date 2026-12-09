import Link from "next/link";
import { ChevronRight, FileText } from "lucide-react";
import { SetupCard } from "@/components/ui/setup-card";

/** Where the details for entry cards (the Aruba re-entry card) are kept. A plain row on a phone, the blue-header card from tablet up. */
export function EntryCardLink() {
  return (
    <>
      <Link href="/profile/entry-card" className="flex items-center gap-3 rounded-xl border bg-card p-4 shadow-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:hidden">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><FileText className="h-5 w-5" aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Details for entry cards</span>
          <span className="block text-xs text-muted-foreground">Saved once for your Aruba re-entry card. Private to you.</span>
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </Link>
      <div className="hidden md:block">
        <SetupCard icon={FileText} title="Details for entry cards" help="Private to you" bodyClassName="p-0">
          <Link href="/profile/entry-card" className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">Saved once for your Aruba re-entry card.</span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
          </Link>
        </SetupCard>
      </div>
    </>
  );
}
