"use client";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { useState } from "react";
import Link from "next/link";
import { Crown, Download } from "lucide-react";

export function MonthlyDownload({ defaultMonth, locked = false, upgradeHref = "/plans", planName = "Business" }: { defaultMonth: string; locked?: boolean; upgradeHref?: string; planName?: string }) {
  const [month, setMonth] = useState(defaultMonth);

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="space-y-1.5">
        <label htmlFor="month" className="text-sm font-medium">
          Month
        </label>
        <input
          id="month"
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm sm:w-auto"
        />
      </div>
      {locked ? (
        <Link href={upgradeHref} className={buttonVariants({ variant: "outline" })} data-testid="month-excel-pro"><Crown className="h-4 w-4 text-amber-600" />Excel is part of {planName}</Link>
      ) : (
      <a
        href={month ? `/api/export/month/${month}/excel` : undefined}
        aria-disabled={!month}
        className={cn(buttonVariants(), "aria-disabled:pointer-events-none aria-disabled:opacity-50")}
      >
        <Download className="h-4 w-4" />
        Download Excel
      </a>
      )}
    </div>
  );
}
