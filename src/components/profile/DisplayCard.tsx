"use client";

import { useState } from "react";
import { LayoutDashboard } from "lucide-react";
import { AccountCard } from "@/components/profile/AccountCard";
import { Alert } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { saveDisplayPrefs, useDisplayPrefs } from "@/lib/use-display-prefs";
import type { HolidayStyle, WelcomeStyle } from "@/lib/display-prefs";
import { Button } from "@/components/ui/button";

const STYLES: { id: WelcomeStyle; label: string; hint: string }[] = [
  { id: "full", label: "Full", hint: "Greeting with your name, the date and the weather" },
  { id: "simple", label: "Simple", hint: "Only your picture, the online mark and the bell" },
];

const HOLIDAY_STYLES: { id: HolidayStyle; label: string; hint: string }[] = [
  { id: "simple", label: "Simple", hint: "Days left, the holiday and a live timer" },
  { id: "full", label: "Complete", hint: "Also the next two holidays and a tip for a longer break" },
];

/** How the top of the dashboard looks, and whether the big holiday card shows. Saved on the profile, so every device follows. */
export function DisplayCard() {
  const prefs = useDisplayPrefs();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const change = async (patch: Partial<typeof prefs>) => {
    setError(null); setSaved(false);
    const e = await saveDisplayPrefs({ ...prefs, ...patch });
    if (e) setError(e); else setSaved(true);
  };
  return (
    <AccountCard id="display" title="Dashboard" icon={LayoutDashboard}
      summary={`${prefs.welcome === "simple" ? "Simple" : "Full"} welcome · holiday card ${prefs.holidayCard ? (prefs.holidayStyle === "full" ? "complete" : "simple") : "off"}`} description="Choose what the top of your dashboard shows">
      <div className="space-y-5" data-testid="display-card">
        {error && <Alert>{error}</Alert>}
        <div role="radiogroup" aria-label="Welcome card" className="space-y-2">
          <p className="text-sm font-semibold">Welcome card</p>
          {STYLES.map((s) => (
            <Button key={s.id} type="button" variant="ghost" role="radio" aria-checked={prefs.welcome === s.id} onClick={() => void change({ welcome: s.id })} data-testid={`display-${s.id}`}
              className={cn("h-auto min-h-14 w-full justify-start gap-3 whitespace-normal rounded-xl border px-3 text-left font-normal", prefs.welcome === s.id ? "border-primary bg-primary/5" : "bg-card")}>
              <span className={cn("h-5 w-5 shrink-0 rounded-full border-2", prefs.welcome === s.id ? "border-primary bg-primary shadow-[inset_0_0_0_3px_hsl(var(--card))]" : "border-muted-foreground/40")} aria-hidden="true" />
              <span><b className="block text-sm">{s.label}</b><span className="block text-xs text-muted-foreground">{s.hint}</span></span>
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1"><b className="block text-sm">Holiday card</b><span className="block text-xs text-muted-foreground">The big card for the next public holiday</span></span>
          <Switch checked={prefs.holidayCard} onChange={(v) => void change({ holidayCard: v })} label="Show the holiday card on Personal" testId="display-holiday" />
        </div>
        {prefs.holidayCard && (
          <div role="radiogroup" aria-label="Holiday card style" className="space-y-2">
            <p className="text-sm font-semibold">Holiday card style</p>
            {HOLIDAY_STYLES.map((s) => (
              <Button key={s.id} type="button" variant="ghost" role="radio" aria-checked={prefs.holidayStyle === s.id} onClick={() => void change({ holidayStyle: s.id })} data-testid={`display-holiday-${s.id}`}
                className={cn("h-auto min-h-14 w-full justify-start gap-3 whitespace-normal rounded-xl border px-3 text-left font-normal", prefs.holidayStyle === s.id ? "border-primary bg-primary/5" : "bg-card")}>
                <span className={cn("h-5 w-5 shrink-0 rounded-full border-2", prefs.holidayStyle === s.id ? "border-primary bg-primary shadow-[inset_0_0_0_3px_hsl(var(--card))]" : "border-muted-foreground/40")} aria-hidden="true" />
                <span><b className="block text-sm">{s.label}</b><span className="block text-xs text-muted-foreground">{s.hint}</span></span>
              </Button>
            ))}
          </div>
        )}
        {saved && <p role="status" className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Saved.</p>}
      </div>
    </AccountCard>
  );
}
