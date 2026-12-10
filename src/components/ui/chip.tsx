import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * The one pill you tap to filter, sort or pick a category. Selected = solid primary.
 * (For a status label that is not tappable, use Chip in leave/parts; for switching views, use Tabs.)
 */
export function ToggleChip({ on, className, ...props }: { on: boolean } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed">) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", on ? "border-primary bg-primary font-semibold text-primary-foreground" : "bg-card hover:bg-accent", className)}
      {...props}
    />
  );
}
