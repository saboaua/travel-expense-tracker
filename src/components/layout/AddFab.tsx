"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Camera, ChevronRight, Coins, Plus, ScrollText, Tag, Upload } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { IconTile } from "@/components/ui/icon-tile";
import { scanHandlers, subscribeScan } from "@/lib/scan-bus";
import { useAccess } from "@/lib/use-access";
import type { IconTone } from "@/lib/icon-tones";

type Choice = { key: string; label: string; hint: string; icon: typeof Camera; tone: IconTone; run: () => void };

/** The round + in the middle of the phone menu: one place to start anything you add, as a sheet that slides up. */
export function AddButton() {
  const pathname = usePathname();
  const router = useRouter();
  const { perms } = useAccess();
  const [open, setOpen] = useState(false);
  const ready = useSyncExternalStore(subscribeScan, () => scanHandlers() !== null, () => false);

  useEffect(() => { setOpen(false); }, [pathname]);

  const go = (href: string) => { setOpen(false); router.push(href); };
  const choices: Choice[] = [
    { key: "scan", label: "Scan a receipt", hint: "Use the camera", icon: Camera, tone: "projects", run: () => { const h = scanHandlers(); setOpen(false); if (h) h.scan(); else router.push("/?scan=1"); } },
    { key: "long", label: "Long receipt", hint: "Take it in parts, we join them", icon: ScrollText, tone: "documents", run: () => { const h = scanHandlers(); setOpen(false); if (h) h.long(); else router.push("/?scan=1"); } },
    ...(ready ? [{ key: "upload", label: "Upload photos", hint: "From your gallery or files", icon: Upload, tone: "documents" as const, run: () => { const h = scanHandlers(); setOpen(false); h?.upload(); } }] : []),
    ...(perms.has("personal") ? [
      { key: "spend", label: "Quick spend", hint: "Type in what you paid", icon: Coins, tone: "spend" as const, run: () => go("/personal/spend") },
      { key: "price", label: "Add a shelf price", hint: "The tag you see in a shop", icon: Tag, tone: "groceries" as const, run: () => go("/personal/groceries/price-check") },
    ] : []),
  ];

  return (
    <>
      <span className="flex flex-1 justify-center">
        <button type="button" onClick={() => setOpen(true)} aria-label="Add" aria-haspopup="dialog" aria-expanded={open} data-testid="add-fab"
          className="press -mt-7 flex h-14 w-14 items-center justify-center rounded-full border-4 border-background bg-primary text-primary-foreground shadow-lg shadow-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
          <Plus className="h-7 w-7" aria-hidden="true" />
        </button>
      </span>
      {open && (
        <BottomSheet title="Add" onClose={() => setOpen(false)} testId="add-sheet">
          <div className="space-y-2">
            {choices.map((c) => (
              <button key={c.key} type="button" data-testid={`add-${c.key}`} onClick={c.run} className="press flex min-h-[60px] w-full items-center gap-3 rounded-xl bg-muted/60 p-2.5 pr-3 text-left hover:bg-muted">
                <IconTile tone={c.tone} className="h-10 w-10"><c.icon className="h-5 w-5" /></IconTile>
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{c.label}</span><span className="block text-xs text-muted-foreground">{c.hint}</span></span>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            ))}
          </div>
        </BottomSheet>
      )}
    </>
  );
}
