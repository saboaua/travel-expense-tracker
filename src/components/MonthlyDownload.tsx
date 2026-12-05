"use client";

import { useState } from "react";
import Link from "next/link";
import { Crown, Download } from "lucide-react";

export function MonthlyDownload({ defaultMonth, locked = false }: { defaultMonth: string; locked?: boolean }) {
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
        <Link href="/personal/pro" className="inline-flex h-11 md:h-10 items-center justify-center gap-2 rounded-lg border bg-card px-4 text-sm font-medium hover:bg-accent" data-testid="month-excel-pro"><Crown className="h-4 w-4 text-amber-600" />Excel is part of Pro</Link>
      ) : (
      <a
        href={month ? `/api/export/month/${month}/excel` : undefined}
        aria-disabled={!month}
        className="inline-flex h-11 md:h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90 aria-disabled:pointer-events-none aria-disabled:opacity-50"
      >
        <Download className="h-4 w-4" />
        Download Excel
      </a>
      )}
    </div>
  );
}
