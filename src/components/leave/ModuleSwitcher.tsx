"use client";

import { useState } from "react";
import { Check, ChevronRight, ChevronsUpDown } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { IconTile } from "@/components/ui/icon-tile";
import type { IconTone } from "@/lib/icon-tones";
import { cn } from "@/lib/utils";

export type Module = { id: string; label: string; icon: LucideIcon; iconTone: IconTone; /** what is waiting, shown as a bubble */ count?: number; /** a short line about this module in the list */ status: string };

/** "Schedule, Jobs & Approvals" */
export const listWords = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`);

/**
 * The phone's module menu: one full-width row that names the module you are in and the others, and a sheet to switch.
 * A row of tabs that scrolls sideways hides what is off screen; this shows everything at once. Larger screens keep the tabs.
 */
export function ModuleSwitcher({ modules, value, onChange, businessName }: { modules: Module[]; value: string; onChange: (id: string) => void; businessName: string }) {
  const [open, setOpen] = useState(false);
  const active = modules.find((m) => m.id === value) ?? modules[0];
  const others = modules.filter((m) => m.id !== active.id);
  const waiting = others.reduce((n, m) => n + (m.count ?? 0), 0);

  return (
    <div className="md:hidden" data-testid="module-switcher">
      <Button type="button" variant="outline" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={`${active.label}. Switch module`} data-testid="module-switch"
        className="h-auto min-h-[72px] w-full justify-between gap-3 whitespace-normal rounded-2xl bg-card px-4 py-3 text-left font-normal">
        <span className="flex min-w-0 items-center gap-3">
          <IconTile tone={active.iconTone} className="h-12 w-12"><active.icon className="h-6 w-6 tone-ink" aria-hidden="true" /></IconTile>
          <span className="min-w-0"><b className="block truncate text-[17px] font-bold">{active.label}</b><span className="block truncate text-sm text-muted-foreground">{listWords(others.map((m) => m.label))}</span></span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-primary">
          {waiting > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground" aria-label={`${waiting} waiting`}>{waiting}</span>}
          Switch<ChevronsUpDown className="h-4 w-4" aria-hidden="true" />
        </span>
      </Button>
      {open && (
        <BottomSheet title="Switch module" onClose={() => setOpen(false)} testId="module-sheet">
          <p className="-mt-2 mb-3 text-sm text-muted-foreground">{businessName} · {modules.length} workspace tools</p>
          <div className="space-y-2" role="list">
            {modules.map((m) => {
              const on = m.id === active.id;
              return (
                <Button key={m.id} type="button" variant="outline" role="listitem" aria-current={on ? "true" : undefined} data-testid={`module-${m.id}`}
                  onClick={() => { setOpen(false); if (!on) onChange(m.id); }}
                  className={cn("h-auto min-h-[72px] w-full justify-between gap-3 whitespace-normal rounded-2xl px-4 py-3 text-left font-normal", on ? "border-2 border-primary bg-primary/10 text-primary hover:bg-primary/10" : "bg-card")}>
                  <span className="flex min-w-0 items-center gap-3">
                    <IconTile tone={m.iconTone} className={cn("h-12 w-12", on && "!bg-white")}><m.icon className="h-6 w-6 tone-ink" aria-hidden="true" /></IconTile>
                    <span className="min-w-0"><b className={cn("block text-[17px] font-bold", !on && "text-foreground")}>{m.label}</b><span className={cn("block text-sm", on ? "text-primary" : "text-muted-foreground")}>{m.status}</span></span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {m.count ? <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-primary/15 px-2 text-sm font-bold text-primary" aria-label={`${m.count} waiting`}>{m.count}</span> : null}
                    {on ? <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="h-4 w-4" aria-hidden="true" /></span> : <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
                  </span>
                </Button>
              );
            })}
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
