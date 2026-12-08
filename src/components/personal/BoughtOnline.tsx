"use client";

import { Globe, Store } from "lucide-react";
import { Tabs } from "@/components/ui/tabs";
import { ToggleChip } from "@/components/ui/chip";
import { ONLINE_SITES, type OnlineSite } from "@/lib/personal/online-orders";

/** In a shop or online. Online asks for the site and when it arrives, and its prices are not shared with any country. */
export function BoughtOnline({ site, arrives, onSite, onArrives }: { site: OnlineSite | null; arrives: string; onSite: (s: OnlineSite | null) => void; onArrives: (d: string) => void }) {
  const online = site !== null;
  return (
    <div data-testid="bought-online" className="space-y-3">
      <div className="text-sm font-medium">Where did you buy it?</div>
      <Tabs semantics="group" fullWidth label="Where did you buy it?" testIdPrefix="where" value={online ? "online" : "shop"} onChange={(v) => onSite(v === "shop" ? null : site ?? "amazon")} options={[{ id: "shop", label: "In a shop", icon: Store }, { id: "online", label: "Online", icon: Globe }]} />
      {online && (
        <div className="space-y-3 rounded-xl border bg-muted/40 p-3" data-testid="online-fields">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Site">
            {ONLINE_SITES.map((s) => (
              <ToggleChip key={s.id} role="radio" aria-checked={site === s.id} on={site === s.id} onClick={() => onSite(s.id)} data-testid={`site-${s.id}`} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} aria-hidden="true" />{s.label}
              </ToggleChip>
            ))}
          </div>
          <div className="space-y-1">
            <label htmlFor="gr-arrives" className="text-sm font-medium">Arrives</label>
            <input id="gr-arrives" type="date" value={arrives} onChange={(e) => onArrives(e.target.value)} data-testid="arrives-on" className="h-12 w-full rounded-xl border bg-background px-3 text-base" />
            <p className="text-xs text-muted-foreground">Optional. It shows under On its way until then. The date above is the day you ordered, not the delivery day.</p>
          </div>
          <p className="text-[13px] leading-relaxed text-muted-foreground" data-testid="online-note">Your budget counts this like any other. Online prices are never shared with a country&apos;s community.</p>
        </div>
      )}
    </div>
  );
}
