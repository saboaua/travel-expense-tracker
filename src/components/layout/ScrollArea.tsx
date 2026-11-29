"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export const SCROLL_AREA_ID = "app-scroll";

/** The element that scrolls on phones (the page itself stays still, so the bottom menu cannot drift). */
export function scrollAreaOrWindow(): { scrollTop: number; scrollTo: (o: ScrollToOptions) => void } {
  const el = typeof document !== "undefined" ? document.getElementById(SCROLL_AREA_ID) : null;
  return el && el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY !== "visible" ? el : { scrollTop: window.scrollY, scrollTo: (o) => window.scrollTo(o) };
}

/** Lists and overviews where pulling down to refresh is safe. Never a form: refreshing would drop what was typed. */
const REFRESH_PATHS = ["/", "/personal", "/personal/groceries", "/personal/shopping", "/personal/shopping/online", "/personal/subscriptions", "/trips", "/reports", "/documents"];
const PULL_AT = 70;

/** Page content. On phones it is the scrolling area between the top of the screen and the bottom menu. */
export function ScrollArea({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const drag = useRef<number | null>(null);
  const canPull = REFRESH_PATHS.includes(pathname);
  // Opening another page starts at the top, as it does when the whole page scrolls
  useEffect(() => {
    document.getElementById(SCROLL_AREA_ID)?.scrollTo({ top: 0 });
  }, [pathname]);

  const start = (e: React.TouchEvent) => { const el = e.currentTarget as HTMLElement; drag.current = canPull && !busy && el.scrollTop <= 0 ? e.touches[0].clientY : null; };
  const move = (e: React.TouchEvent) => {
    if (drag.current == null) return;
    const dy = e.touches[0].clientY - drag.current;
    if (dy <= 0) { setPull(0); return; }
    setPull(Math.min(110, dy * 0.5));
  };
  const end = () => {
    if (drag.current == null) return;
    drag.current = null;
    if (pull >= PULL_AT / 1.4) {
      // the page is rebuilt, so what it loads itself is loaded again too
      setBusy(true); setPull(PULL_AT / 1.4); router.refresh(); setRound((n) => n + 1);
      window.setTimeout(() => { setBusy(false); setPull(0); }, 700);
    } else setPull(0);
  };

  return (
    <div id={SCROLL_AREA_ID} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end} className="max-md:min-h-0 max-md:flex-1 max-md:overflow-y-auto max-md:overscroll-y-contain print:!overflow-visible md:pl-20 lg:pl-64">
      {canPull && (pull > 0 || busy) && (
        <div className="flex items-center justify-center overflow-hidden text-muted-foreground md:hidden" style={{ height: pull }} role="status" data-testid="pull-refresh">
          <Loader2 className={`h-5 w-5 ${busy ? "animate-spin" : ""}`} style={busy ? undefined : { transform: `rotate(${pull * 4}deg)` }} aria-hidden="true" />
          <span className="sr-only">{busy ? "Updating" : "Pull to update"}</span>
        </div>
      )}
      <div key={`${pathname}:${round}`} className="anim-page">{children}</div>
    </div>
  );
}
