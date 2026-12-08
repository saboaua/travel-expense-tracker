import Link from "next/link";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The one page header: title, a line of help, and the page's main action on the right (below on a phone).
 * `as="h2"` is the smaller header of a section that sits under a page title (Trips and Reports under Business).
 */
export function PageHeader({ title, description, actions, className, as = "h1", icon, plain }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string; as?: "h1" | "h2"; /** The page icon tile shown before the title */ icon?: React.ReactNode; /** No line under the header (pages made of cards) */ plain?: boolean }) {
  const Heading = as;
  const section = as === "h2";
  return (
    <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between", section || plain ? "pb-0" : "border-b pb-6", className)}>
      <div className="min-w-0">
        {icon ? (
          <div className="flex items-center gap-3">{icon}<Heading className={section ? "text-xl font-bold tracking-tight md:text-2xl" : "text-2xl font-bold tracking-tight md:text-3xl"}>{title}</Heading></div>
        ) : (
          <Heading className={section ? "text-xl font-bold tracking-tight md:text-2xl" : "text-2xl font-bold tracking-tight md:text-3xl"}>{title}</Heading>
        )}
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3 [&>*]:max-sm:w-full">{actions}</div>}
    </div>
  );
}

/** The one back link: an arrow and the name of the page it goes to ("Trips", not "Back to trips"). */
export function BackLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground", className)}>
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {children}
    </Link>
  );
}

/** Edit and Delete for a detail page: two labelled buttons, side by side and equal on a phone, natural width beside the title on a wide screen. */
export function EditDeleteActions({ editHref, onDelete, busy }: { editHref: string; onDelete: () => void; busy?: boolean }) {
  return (
    <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
      <Link href={editHref} className={cn(buttonVariants({ variant: "outline" }), "gap-2")} data-testid="detail-edit"><Pencil className="h-4 w-4" aria-hidden="true" />Edit</Link>
      <Button type="button" variant="outline" className="gap-2 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700" onClick={onDelete} disabled={busy} data-testid="detail-delete"><Trash2 className="h-4 w-4" aria-hidden="true" />Delete</Button>
    </div>
  );
}
