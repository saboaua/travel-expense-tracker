"use client";

import { useState } from "react";
import { Plus, Share, Smartphone, MoreVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Tabs } from "@/components/ui/tabs";
import { INSTALL_STEPS, type Platform } from "@/lib/leave/link-ui";

/** "Add to your home screen" with Android and iPhone steps. Shown once; the page decides when and remembers the answer. */
export function AddToHomeScreen({ platform, onClose }: { platform: Platform; onClose: () => void }) {
  const [tab, setTab] = useState<"android" | "ios">(platform === "android" ? "android" : "ios");
  const icons = tab === "ios" ? [Share, Plus] : [MoreVertical, Smartphone];
  return (
    <BottomSheet title="Add to your home screen" onClose={onClose} testId="link-install">
      <p className="-mt-2 mb-3 text-sm text-muted-foreground">Open your time off page in one tap</p>
      <Tabs label="Phone" size="sm" fullWidth semantics="group" value={tab} onChange={(v) => setTab(v as typeof tab)} options={[{ id: "android", label: "Android", icon: Smartphone }, { id: "ios", label: "iPhone", icon: Smartphone }]} />
      <ol className="mt-4 space-y-3">
        {INSTALL_STEPS[tab].map((s, i) => {
          const Icon = icons[i];
          return (
            <li key={s.title} className="flex items-center gap-3">
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border bg-muted/50 text-xs font-bold">{s.word ?? (Icon && <Icon className="h-5 w-5 text-primary" />)}</span>
              <div className="text-sm"><b>{s.title}</b>{s.detail && <><br /><span className="text-muted-foreground">{s.detail}</span></>}</div>
            </li>
          );
        })}
      </ol>
      <div className="mt-5 grid gap-2"><Button size="xl" onClick={onClose} data-testid="install-got-it">Got it</Button><Button variant="outline" onClick={onClose} data-testid="install-not-now">Not now</Button></div>
    </BottomSheet>
  );
}
