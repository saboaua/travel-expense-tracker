"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * The one popup of the app: a sheet that slides up from the bottom of the phone, over the bottom menu, with a handle, a title and a
 * close button. A centred panel on larger screens. Tapping outside or pressing Escape closes it. On a phone the handle and title
 * can be dragged down to close it, like in any app.
 */
export function BottomSheet({ title, onClose, children, testId, tall = false, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; testId?: string; tall?: boolean; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; dy: number; t: number } | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  // Focus moves into the sheet when it opens and goes back to where it was when it closes
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const p = panel.current;
    if (p && !p.contains(document.activeElement)) p.focus({ preventScroll: true });
    return () => { before?.focus?.({ preventScroll: true }); };
  }, []);

  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    drag.current = { y: e.clientY, dy: 0, t: Date.now() };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; const p = panel.current;
    if (!d || !p) return;
    d.dy = Math.max(0, e.clientY - d.y);
    p.style.transition = "none"; p.style.transform = `translateY(${d.dy}px)`;
  };
  const up = () => {
    const d = drag.current; const p = panel.current;
    drag.current = null;
    if (!d || !p) return;
    const fast = d.dy / Math.max(1, Date.now() - d.t) > 0.6;
    if (d.dy > 110 || (fast && d.dy > 30)) { onClose(); return; }
    p.style.transition = "transform 0.18s ease"; p.style.transform = "";
  };

  return (
    <div className="app-frame anim-fade fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title} data-testid={testId} onClick={onClose}>
      <div ref={panel} tabIndex={-1} className={`anim-sheet w-full ${wide ? "max-w-2xl" : "max-w-md"} overflow-y-auto rounded-t-2xl bg-card p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl outline-none sm:rounded-2xl ${tall ? "max-h-[94%]" : "max-h-[88%]"}`} onClick={(e) => e.stopPropagation()}>
        <div className="touch-none select-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="sheet-drag">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border sm:hidden" aria-hidden="true" />
          <div className="mb-3 flex items-center gap-2">
            <h2 className="flex-1 text-lg font-bold">{title}</h2>
            <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close" className="shrink-0 text-muted-foreground"><X className="h-5 w-5" /></Button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
