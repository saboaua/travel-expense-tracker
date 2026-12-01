"use client";

import { Camera, ChevronRight, ScrollText, Tag } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { IconTile } from "@/components/ui/icon-tile";

/** The arrow next to Scan: one photo, a long receipt in parts, or (where Personal is on) the price tags on a shelf. Bottom sheet on phones, a centred panel on larger screens. */
export function ScanModeSheet({ onScan, onLong, onLabels, onClose }: { onScan: () => void; onLong: () => void; onLabels?: () => void; onClose: () => void }) {
  const row = "flex min-h-[60px] w-full items-center gap-3 rounded-xl border-2 p-2.5 pr-3 text-left transition-colors hover:bg-muted active:border-primary active:bg-primary/5";
  return (
    <BottomSheet title="How do you want to scan?" onClose={onClose} testId="scan-mode-sheet">
        <div className="space-y-2">
          <button type="button" data-testid="scan-mode-one" onClick={onScan} className={`${row} border-border [@media(hover:hover)_and_(pointer:fine)]:!hidden`}>
            <IconTile tone="projects" className="h-10 w-10"><Camera className="h-5 w-5" /></IconTile>
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">Scan a receipt</span><span className="block text-xs text-muted-foreground">One photo of the receipt</span></span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
          <button type="button" data-testid="scan-mode-long" onClick={onLong} className={`${row} border-border`}>
            <IconTile tone="documents" className="h-10 w-10"><ScrollText className="h-5 w-5" /></IconTile>
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">Long receipt</span><span className="block text-xs text-muted-foreground">Take it in parts. We join them for you.</span></span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
          {onLabels && (
            <button type="button" data-testid="scan-mode-labels" onClick={onLabels} className={`${row} border-primary/60`}>
              <IconTile tone="groceries" className="h-10 w-10"><Tag className="h-5 w-5" /></IconTile>
              <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">Shelf price labels</span><span className="block text-xs text-muted-foreground">Photo the price tags in a shop. Read up to 12.</span></span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="mt-3 text-center text-xs text-muted-foreground">{onLabels ? "Receipts are saved as one image. Shelf label photos are only read, never kept." : "Your photo is saved as one image either way"}</p>
    </BottomSheet>
  );
}
