"use client";

import { useEffect, useRef } from "react";
import { Input } from "@/components/ui/input";
import { cleanCode, codeBoxes, currentBox } from "@/lib/leave/link-ui";
import { cn } from "@/lib/utils";

/**
 * Six boxes for the 6-digit code. One real input sits invisibly on top, so paste, the phone's one-time-code suggestion and the numeric keyboard all work.
 * `bad` colours the boxes red after a wrong code.
 */
export function CodeBoxes({ value, onChange, onEnter, bad, disabled, label = "6-digit code" }: { value: string; onChange: (v: string) => void; onEnter?: () => void; bad?: boolean; disabled?: boolean; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const boxes = codeBoxes(value);
  const at = currentBox(value);
  return (
    <div className="relative mx-auto w-fit" data-testid="code-boxes">
      <div className="flex gap-2" aria-hidden="true">
        {boxes.map((d, i) => (
          <span key={i} className={cn("flex h-14 w-11 items-center justify-center rounded-xl border-2 bg-card text-2xl font-bold tabular-nums transition-colors", bad ? "border-red-400 bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200" : d ? "border-primary/40" : i === at ? "border-primary ring-2 ring-primary/25" : "border-input")}>{d}</span>
        ))}
      </div>
      <Input
        ref={ref}
        value={value}
        onChange={(e) => onChange(cleanCode(e.target.value))}
        onKeyDown={(e) => { if (e.key === "Enter") onEnter?.(); }}
        disabled={disabled}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={14}
        aria-label={label}
        aria-invalid={bad || undefined}
        className="absolute inset-0 h-full w-full cursor-text border-0 bg-transparent text-transparent opacity-0 caret-transparent"
        data-testid="code-input"
      />
    </div>
  );
}
