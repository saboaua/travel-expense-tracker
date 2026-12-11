"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";

export const SCROLL_AREA_ID = "app-scroll";

/** The element that scrolls on phones (the page itself stays still, so the bottom menu cannot drift). */
export function scrollAreaOrWindow(): { scrollTop: number; scrollTo: (o: ScrollToOptions) => void } {
  const el = typeof document !== "undefined" ? document.getElementById(SCROLL_AREA_ID) : null;
  return el && el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY !== "visible" ? el : { scrollTop: window.scrollY, scrollTo: (o) => window.scrollTo(o) };
}

/** Lists and overviews where pulling down to refresh is safe. Never a form: refreshing would drop what was typed. */
const REFRESH_PATHS = ["/", "/personal", "/personal/groceries", "/personal/shopping", "/personal/shopping/online", "/personal/subscriptions", "/trips", "/reports", "/documents"];
const PULL_AT = 70;

/** What the page's own back link and title say; used for the bar that stays at the top after the header has scrolled away. */
type Bar = { title: string; href: string; back: string };

/** True when a touch began in a popup, a menu, a field or something that scrolls on its own: those gestures belong to it, not to the page. */
function touchIsOutsidePage(target: EventTarget | null, area: HTMLElement): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== area) {
    if (!area.contains(el) || el.hasAttribute("data-no-pull") || el.getAttribute("role") === "dialog") return true; // a portal lives outside the area in the DOM
    const style = getComputedStyle(el);
    if (style.position === "fixed") return true;
    if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) return true;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
    el = el.parentElement;
  }
  return !el && !!target; // never reached the area: it came through a portal
}

/** Page content. On phones it is the scrolling area between the top of the screen and the bottom menu. */
export function ScrollArea({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const drag = useRef<number | null>(null);
  const [bar, setBar] = useState<Bar | null>(null);
  const frame = useRef(0);
  const canPull = REFRESH_PATHS.includes(pathname);
  // Opening another page starts at the top, as it does when the whole page scrolls
  useEffect(() => {
    document.getElementById(SCROLL_AREA_ID)?.scrollTo({ top: 0 });
    setBar(null);
  }, [pathname]);

  // Once the page title has scrolled out of sight, a slim bar keeps the way back and the title at the top (phones only).
  const onScroll = (e: React.UIEvent<HTMLElement>) => {
    const el = e.currentTarget;
    if (frame.current) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0;
      const h1 = el.querySelector("h1");
      const back = el.querySelector<HTMLAnchorElement>("a:has(.lucide-arrow-left)");
      const title = h1?.textContent?.trim() ?? "";
      const gone = !!h1 && h1.getBoundingClientRect().bottom < el.getBoundingClientRect().top + 8;
      const href = back?.getAttribute("href");
      setBar(gone && title && href ? { title, href, back: back?.textContent?.trim() ?? "" } : null);
    });
  };

  const start = (e: React.TouchEvent) => {
    const el = e.currentTarget as HTMLElement;
    // React sends touches from a portal (a popup, a sheet) up through the page too, so a finger scrolling a form must not count as pulling the page.
    drag.current = canPull && !busy && el.scrollTop <= 0 && !touchIsOutsidePage(e.target, el) ? e.touches[0].clientY : null;
  };
  const move = (e: React.TouchEvent) => {
    if (drag.current == null) return;
    if ((e.currentTarget as HTMLElement).scrollTop > 0) { drag.current = null; setPull(0); return; } // the page itself scrolled: not a pull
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
    <div id={SCROLL_AREA_ID} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end} onScroll={onScroll} className="max-md:min-h-0 max-md:flex-1 max-md:overflow-y-auto max-md:overscroll-y-contain print:!overflow-visible md:pl-20 lg:pl-64">
      {canPull && (pull > 0 || busy) && (
        <div className="flex items-center justify-center overflow-hidden text-muted-foreground md:hidden" style={{ height: pull }} role="status" data-testid="pull-refresh">
          <Loader2 className={`h-5 w-5 ${busy ? "animate-spin" : ""}`} style={busy ? undefined : { transform: `rotate(${pull * 4}deg)` }} aria-hidden="true" />
          <span className="sr-only">{busy ? "Updating" : "Pull to update"}</span>
        </div>
      )}
      {bar && (
        <div className="fixed inset-x-0 top-0 z-30 flex min-h-11 items-center gap-1 border-b bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur md:hidden" data-testid="scroll-bar">
          <Link href={bar.href} aria-label={bar.back ? `Back to ${bar.back}` : "Back"} className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="h-5 w-5" aria-hidden="true" /></Link>
          <span className="min-w-0 flex-1 truncate pr-4 text-base font-bold">{bar.title}</span>
        </div>
      )}
      <div key={`${pathname}:${round}`} className="anim-page">{children}</div>
    </div>
  );
}
