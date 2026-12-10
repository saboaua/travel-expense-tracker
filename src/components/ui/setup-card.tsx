import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The one setup card: a light brand-tint header (a solid brand icon tile, title, one line of help, a chip or action on the right)
 * and the fields below. Every page that sets something up uses it, so they all look the same.
 * The header tint is the brand colour (`bg-primary/10`), never red, amber or green; the page stays calm, with one solid blue tile per card.
 */
export function SetupCard({ icon: Icon, iconNode, headingId, title, help, end, children, className, bodyClassName, id, ...rest }: {
  icon?: LucideIcon; /** Instead of the icon tile: a business logo, say */ iconNode?: React.ReactNode; /** Id for the title, so the card can be labelled by it */ headingId?: string; title: React.ReactNode; help?: React.ReactNode; /** A HeaderChip or a small button, shown on the right of the header */ end?: React.ReactNode;
  children?: React.ReactNode; className?: string; bodyClassName?: string; id?: string; "data-testid"?: string;
}) {
  return (
    <section id={id} aria-labelledby={headingId} className={cn("overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-sm", className)} {...rest}>
      <header className="flex items-center gap-3 border-b bg-primary/10 px-4 py-3.5">
        {iconNode ?? (Icon && <span aria-hidden="true" className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px] bg-primary text-primary-foreground"><Icon className="h-[18px] w-[18px]" /></span>)}
        <span className="min-w-0 flex-1">
          <h2 id={headingId} className="text-[15px] font-bold leading-tight text-foreground">{title}</h2>
          {help && <span className="mt-0.5 block text-xs leading-tight text-muted-foreground">{help}</span>}
        </span>
        {end && <span className="shrink-0">{end}</span>}
      </header>
      <div className={cn("space-y-4 p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/** A white pill for the right side of a SetupCard header: "Active", "1 of 2 set up", a total. */
export function HeaderChip({ children, tone = "plain", className }: { children: React.ReactNode; tone?: "plain" | "good"; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-2.5 py-1 text-xs font-bold", tone === "good" ? "text-green-700" : "text-primary", className)}>
      {tone === "good" && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** A rounded status chip for the title row of a page ("3 of 8 active", "AWG 620.10 / mo"). */
export function StatusChip({ children, soft, className }: { children: React.ReactNode; soft?: boolean; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold", soft ? "border-primary/25 bg-primary/10 text-primary" : "bg-card", className)}>{children}</span>;
}

/** A small white button for the right side of a SetupCard header ("Remove"). */
export function HeaderAction({ danger, className, ...props }: Omit<React.ComponentProps<typeof Button>, "variant" | "size"> & { danger?: boolean }) {
  return <Button type="button" variant={danger ? "onBrandDanger" : "onBrand"} className={cn("h-8 px-3 text-xs md:h-8", className)} {...props} />;
}
