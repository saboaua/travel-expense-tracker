"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Pencil, Trash2 } from "lucide-react";

const OPEN = 112; // two 56px buttons

/**
 * A list row that slides left to show Edit and Delete, like in a phone app. Tap works as before; the buttons are also reachable by keyboard
 * (they are real buttons, only hidden from view until the row is open).
 */
export function SwipeRow({ children, editHref, onDelete, label }: { children: React.ReactNode; editHref: string; onDelete: () => void; label: string }) {
  const [x, setX] = useState(0);
  const start = useRef<{ x: number; y: number; from: number; locked: "h" | "v" | null } | null>(null);
  const moved = useRef(false);
  const settle = (to: number) => { setX(to); };

  return (
    <div className="relative overflow-hidden rounded-xl" data-testid="swipe-row">
      <div className="absolute inset-y-0 right-0 flex" style={{ width: OPEN }} aria-hidden={x === 0}>
        <Link href={editHref} tabIndex={x === 0 ? -1 : 0} aria-label={`Edit ${label}`} className="flex w-14 flex-col items-center justify-center gap-0.5 bg-blue-600 text-xs font-semibold text-white"><Pencil className="h-4 w-4" aria-hidden="true" />Edit</Link>
        <button type="button" tabIndex={x === 0 ? -1 : 0} aria-label={`Delete ${label}`} data-testid="swipe-delete" onClick={() => { settle(0); onDelete(); }} className="flex w-14 flex-col items-center justify-center gap-0.5 bg-red-600 text-xs font-semibold text-white"><Trash2 className="h-4 w-4" aria-hidden="true" />Delete</button>
      </div>
      <div
        className="relative bg-background"
        style={{ transform: `translateX(${x}px)`, transition: start.current ? "none" : "transform 0.2s ease" }}
        onTouchStart={(e) => { const t = e.touches[0]; start.current = { x: t.clientX, y: t.clientY, from: x, locked: null }; moved.current = false; }}
        onTouchMove={(e) => {
          const s = start.current; if (!s) return;
          const t = e.touches[0]; const dx = t.clientX - s.x, dy = t.clientY - s.y;
          if (!s.locked) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; s.locked = Math.abs(dx) > Math.abs(dy) ? "h" : "v"; }
          if (s.locked === "v") return;
          moved.current = true;
          setX(Math.min(0, Math.max(-OPEN - 24, s.from + dx)));
        }}
        onTouchEnd={() => { const s = start.current; start.current = null; if (s?.locked === "h") settle(x < -OPEN / 2 ? -OPEN : 0); else settle(x); }}
        onClickCapture={(e) => { if (moved.current) { e.preventDefault(); e.stopPropagation(); moved.current = false; } else if (x !== 0) { e.preventDefault(); e.stopPropagation(); settle(0); } }}
      >
        {children}
      </div>
    </div>
  );
}
