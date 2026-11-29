"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Camera, ChevronRight, Coins, Plus, Tag, Upload } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { IconTile } from "@/components/ui/icon-tile";
import { scanHandlers, subscribeScan } from "@/lib/scan-bus";
import { SCROLL_AREA_ID } from "@/components/layout/ScrollArea";
import { useAccess } from "@/lib/use-access";
import type { IconTone } from "@/lib/icon-tones";

/** Pages where a + button makes sense: the main lists, not forms or details. */
const FAB_PATHS = ["/", "/personal", "/personal/groceries", "/personal/shopping"];

type Choice = { key: string; label: string; hint: string; icon: typeof Camera; tone: IconTone; run: () => void };

/** The + button on phones: one place to start anything you add, as a sheet that slides up. */
export function AddFab() {
  const pathname = usePathname();
  const router = useRouter();
  const { perms } = useAccess();
  const [open, setOpen] = useState(false);
  const ready = useSyncExternalStore(subscribeScan, () => scanHandlers() !== null, () => false);
  const shown = FAB_PATHS.includes(pathname);

  useEffect(() => { setOpen(false); }, [pathname]);
  // The last row of a page is never hidden behind the button
  useEffect(() => {
    const el = document.getElementById(SCROLL_AREA_ID);
    if (!el || !shown) return;
    el.classList.add("max-md:pb-20");
    return () => el.classList.remove("max-md:pb-20");
  }, [shown]);
  if (!shown) return null;

  const go = (href: string) => { setOpen(false); router.push(href); };
  const choices: Choice[] = [
    { key: "scan", label: "Scan a receipt", hint: "Use the camera", icon: Camera, tone: "projects", run: () => { const h = scanHandlers(); setOpen(false); if (h) h.scan(); else router.push("/?scan=1"); } },
    ...(ready ? [{ key: "upload", label: "Upload photos", hint: "From your gallery or files", icon: Upload, tone: "documents" as const, run: () => { const h = scanHandlers(); setOpen(false); h?.upload(); } }] : []),
    ...(perms.has("personal") ? [
      { key: "spend", label: "Quick spend", hint: "Type in what you paid", icon: Coins, tone: "spend" as const, run: () => go("/personal/spend") },
      { key: "price", label: "Add a shelf price", hint: "The tag you see in a shop", icon: Tag, tone: "groceries" as const, run: () => go("/personal/groceries/price-check") },
    ] : []),
  ];

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Add" aria-haspopup="dialog" data-testid="add-fab"
        className="press fixed bottom-[calc(4rem+env(safe-area-inset-bottom)*0.3+1rem)] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 md:hidden print:hidden">
        <Plus className="h-7 w-7" aria-hidden="true" />
      </button>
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
