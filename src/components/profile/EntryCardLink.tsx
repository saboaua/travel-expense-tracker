import Link from "next/link";
import { ChevronRight, FileText } from "lucide-react";

/** Where the details for entry cards (the Aruba re-entry card) are kept: a plain row, like the other profile sections. */
export function EntryCardLink() {
  return (
    <Link href="/profile/entry-card" className="flex min-h-16 items-center gap-3 rounded-xl border bg-card px-4 py-3 text-card-foreground shadow-sm transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary/10 text-primary"><FileText className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-snug">Details for entry cards</span>
        <span className="block truncate text-[13px] text-muted-foreground">Saved once for your Aruba re-entry card. Private to you.</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
