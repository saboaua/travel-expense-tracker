import Link from "next/link";
import { ChevronRight, FileText } from "lucide-react";
import { SetupCard } from "@/components/ui/setup-card";

/** Where the details for entry cards (the Aruba re-entry card) are kept. */
export function EntryCardLink() {
  return (
    <SetupCard icon={FileText} title="Details for entry cards" help="Private to you" bodyClassName="p-0">
      <Link href="/profile/entry-card" className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">Saved once for your Aruba re-entry card.</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </Link>
    </SetupCard>
  );
}
