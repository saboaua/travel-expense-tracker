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
  { id: "full", label: "Full", hint: "Days left, the holiday and a live timer, plus the next two holidays and a tip for a longer break" },
  { id: "simple", label: "Simple", hint: "Only the days left, the holiday and a live timer" },
];

/** One "pick one" list, the same for every choice on this card. */
function Choice<T extends string>({ label, options, value, onPick, testId }: { label: string; options: { id: T; label: string; hint: string }[]; value: T; onPick: (v: T) => void; testId: (id: T) => string }) {
  return (
    <div role="radiogroup" aria-label={label} className="space-y-2">
      <p className="text-sm font-semibold">{label}</p>
      {options.map((o) => (
        <Button key={o.id} type="button" variant="ghost" role="radio" aria-checked={value === o.id} onClick={() => onPick(o.id)} data-testid={testId(o.id)}
          className={cn("h-auto min-h-14 w-full justify-start gap-3 whitespace-normal rounded-xl border px-3 text-left font-normal", value === o.id ? "border-primary bg-primary/5" : "bg-card")}>
          <span className={cn("h-5 w-5 shrink-0 rounded-full border-2", value === o.id ? "border-primary bg-primary shadow-[inset_0_0_0_3px_hsl(var(--card))]" : "border-muted-foreground/40")} aria-hidden="true" />
          <span><b className="block text-sm">{o.label}</b><span className="block text-xs text-muted-foreground">{o.hint}</span></span>
        </Button>
      ))}
    </div>
  );
}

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
      summary={`${prefs.welcome === "simple" ? "Simple" : "Full"} welcome · holiday card ${prefs.holidayCard ? (prefs.holidayStyle === "full" ? "full" : "simple") : "off"}`} description="Choose what the top of your dashboard shows">
      <div className="space-y-5" data-testid="display-card">
        {error && <Alert>{error}</Alert>}
        <Choice label="Welcome card" options={STYLES} value={prefs.welcome} onPick={(v) => void change({ welcome: v })} testId={(id) => `display-${id}`} />
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1"><b className="block text-sm">Holiday card</b><span className="block text-xs text-muted-foreground">The card for the next public holiday</span></span>
          <Switch checked={prefs.holidayCard} onChange={(v) => void change({ holidayCard: v })} label="Show the holiday card on Personal" testId="display-holiday" />
        </div>
        {prefs.holidayCard && <Choice label="Holiday card style" options={HOLIDAY_STYLES} value={prefs.holidayStyle} onPick={(v) => void change({ holidayStyle: v })} testId={(id) => `display-holiday-${id}`} />}
        {saved && <p role="status" className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Saved.</p>}
      </div>
    </AccountCard>
  );
}
