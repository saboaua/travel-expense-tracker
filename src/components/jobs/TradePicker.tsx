"use client";

import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LEAVE_ONLY } from "@/lib/jobs/templates";
import { TRADES } from "@/lib/jobs/trades";
import { cn } from "@/lib/utils";

/** The kinds of business to choose from, plus "only leave and schedule". One list for the start wizard and for Manage → Business. */
export function TradePicker({ value, onChange, disabled, current }: { value: string | null; onChange: (id: string) => void; disabled?: boolean; /** the one the business has now, marked */ current?: string | null }) {
  const options = [...TRADES.map((t) => ({ id: t.id as string, label: t.label, hint: t.hint })), { id: LEAVE_ONLY, label: "Only leave and schedule", hint: "Vacation, sick leave and your team's schedule" }];
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" role="group" aria-label="Kind of business" data-testid="trade-picker">
      {options.map((t) => {
        const on = value === t.id;
        return (
          <Button key={t.id} type="button" variant={on ? "tint" : "outline"} aria-pressed={on} disabled={disabled} onClick={() => onChange(t.id)} data-testid={`trade-${t.id}`}
            className={cn("h-auto min-h-14 w-full flex-col items-start justify-center gap-0.5 whitespace-normal px-4 py-2.5 text-left md:h-auto", t.id === LEAVE_ONLY && "sm:col-span-2 lg:col-span-3")}>
            <span className="flex w-full items-center gap-2 text-[15px] font-bold">{t.label}{t.id === current ? " (current)" : ""}{on && <Check className="ml-auto h-4 w-4" aria-hidden="true" />}</span>
            <span className="text-[13px] font-normal text-muted-foreground">{t.hint}</span>
          </Button>
        );
      })}
    </div>
  );
}
