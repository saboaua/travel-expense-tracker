"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { toneStyle, type IconTone } from "@/lib/icon-tones";

export type TabOption = { id: string; label: React.ReactNode; icon?: LucideIcon; count?: number; /** Shows the count as a filled bubble, for something waiting on you */ badge?: boolean; href?: string; /** Colors the icon with its feature's color */ iconTone?: IconTone; disabled?: boolean };

/**
 * The one tab control: a soft track with a raised selected tab. `lg` switches between views (Business / Personal,
 * Trips / Reports); `md` filters a list (All / Needs attention) and can show counts. With `href` the tabs are links.
 */
export function Tabs({ options, value, onChange, label, size = "md", fullWidth = false, wrap = false, chips = false, semantics = "tabs", idPrefix = "tab", panelPrefix, testIdPrefix, className }: {
  options: TabOption[];
  value: string;
  onChange?: (id: string) => void;
  label: string;
  size?: "lg" | "md" | "sm";
  fullWidth?: boolean;
  /** Many short tabs: they wrap onto a second row instead of scrolling sideways */
  wrap?: boolean;
  /** A second row of choices under the main tabs: separate pills in one row that scrolls sideways, so it never looks like another tab bar */
  chips?: boolean;
  semantics?: "tabs" | "group" | "nav";
  /** Tab ids are `${idPrefix}-${option id}`; with `panelPrefix` each tab also points at the panel `${panelPrefix}-${option id}` */
  idPrefix?: string;
  panelPrefix?: string;
  /** Each tab gets data-testid `${testIdPrefix}-${option id}` */
  testIdPrefix?: string;
  className?: string;
}) {
  // Too many tabs for the width: the track scrolls sideways instead of running off the screen, and the chosen tab is kept in view
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const t = ref.current;
    const on = t?.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"], [aria-current="page"]');
    if (!t || !on || t.scrollWidth <= t.clientWidth) return;
    t.scrollTo({ left: on.offsetLeft - (t.clientWidth - on.offsetWidth) / 2, behavior: "smooth" });
  }, [value]);
  // chips: a soft fade on the right edge says there is more to scroll to
  useEffect(() => {
    const t = ref.current;
    if (!t || !chips) return;
    const mark = () => { t.dataset.more = t.scrollWidth > t.clientWidth + t.scrollLeft + 4 ? "1" : "0"; };
    mark();
    t.addEventListener("scroll", mark, { passive: true });
    window.addEventListener("resize", mark);
    return () => { t.removeEventListener("scroll", mark); window.removeEventListener("resize", mark); };
  }, [chips, options.length]);
  const item = chips ? cn("flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-h-11 md:min-h-9") : cn(
    "flex shrink-0 flex-1 items-center justify-center gap-2 whitespace-nowrap font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    size === "lg" && "min-h-12 rounded-xl px-6 text-[15px] sm:flex-none",
    size === "md" && "min-h-11 md:min-h-9 rounded-lg px-3.5 text-sm font-medium max-sm:px-1.5 max-sm:text-[13px] sm:flex-none",
    size === "sm" && "min-h-11 md:min-h-8 rounded-md px-3 text-xs font-medium max-sm:px-2 sm:flex-none"
  );
  // fullWidth: every tab shares the row on desktop too, instead of shrinking to its label
  const stretch = fullWidth && !chips ? "sm:flex-1" : "";
  const tone = (on: boolean) => (chips ? (on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground") : on ? "bg-raised text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground");
  const inner = (o: TabOption, on: boolean) => (
    <>
      {o.icon && <o.icon style={o.iconTone ? toneStyle(o.iconTone) : undefined} className={cn(size === "lg" ? "h-5 w-5" : "h-4 w-4", o.iconTone ? "tone-ink" : on && "text-primary")} aria-hidden="true" />}
      {o.label}
      {o.count !== undefined && (o.badge ? <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold leading-5 tabular-nums text-primary-foreground" aria-label={`${o.count} waiting`}>{o.count}</span> : <span className="text-xs font-normal opacity-70">{o.count}</span>)}
    </>
  );
  const track = chips ? cn("-mx-4 flex w-auto gap-2 overflow-x-auto overscroll-x-contain px-4 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:mx-0 md:flex-wrap md:overflow-visible md:px-0 data-[more=1]:[mask-image:linear-gradient(to_right,black_calc(100%-32px),transparent)] md:data-[more=1]:[mask-image:none]", className) : cn("relative flex max-w-full overflow-x-auto overscroll-x-contain rounded-2xl bg-muted p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", size !== "lg" && "rounded-xl", fullWidth ? "w-full" : "w-full sm:inline-flex sm:w-auto", size === "sm" && !wrap && "w-auto p-0.5", wrap && "flex-wrap gap-0.5 overflow-visible p-0.5", className);

  if (semantics === "nav") {
    return (
      <nav ref={ref as React.RefObject<HTMLElement>} aria-label={label} className={track}>
        {options.map((o) => {
          const on = o.id === value;
          return <Link key={o.id} href={o.href ?? "#"} aria-current={on ? "page" : undefined} data-testid={testIdPrefix ? `${testIdPrefix}-${o.id}` : undefined} className={cn(item, tone(on))}>{inner(o, on)}</Link>;
        })}
      </nav>
    );
  }
  return (
    <div ref={ref as React.RefObject<HTMLDivElement>} role={semantics === "tabs" ? "tablist" : "group"} aria-label={label} className={track}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            {...(semantics === "tabs" ? { role: "tab", "aria-selected": on, id: `${idPrefix}-${o.id}`, ...(panelPrefix ? { "aria-controls": `${panelPrefix}-${o.id}` } : {}) } : { "aria-pressed": on })}
            onClick={() => onChange?.(o.id)}
            disabled={o.disabled}
            data-testid={testIdPrefix ? `${testIdPrefix}-${o.id}` : undefined}
            className={cn(item, tone(on), stretch, "disabled:opacity-40")}
          >
            {inner(o, on)}
          </button>
        );
      })}
    </div>
  );
}
