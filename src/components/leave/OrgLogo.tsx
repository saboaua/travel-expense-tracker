import { Building2 } from "lucide-react";
import { cn } from "@/lib/utils";

const SIZE = { sm: "h-12 w-12", md: "h-14 w-14", lg: "h-20 w-20" } as const;

/** A business's round logo, or a dashed round placeholder until the owner adds one. */
export function OrgLogo({ logo, size = "sm", className }: { logo?: string | null; size?: keyof typeof SIZE; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (logo) return <img src={logo} alt="" className={cn(SIZE[size], "shrink-0 rounded-full border bg-white object-contain p-1", className)} data-testid="org-logo" />;
  return (
    <span className={cn(SIZE[size], "flex shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-muted-foreground/40 text-muted-foreground", className)} aria-hidden="true" data-testid="org-logo-empty">
      <Building2 className={size === "lg" ? "h-8 w-8" : "h-5 w-5"} />
    </span>
  );
}
