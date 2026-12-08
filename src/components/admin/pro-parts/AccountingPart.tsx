"use client";

import { Crown, FileSpreadsheet } from "lucide-react";
import { ProSubHeader } from "@/components/admin/ProSubHeader";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { PROGRAMS } from "@/lib/accounting";

/** Accounting export is a Business feature. Change its plan under Plans, Choose which plan has each feature. These are the formats people can pick. */
export function AccountingPart() {
  return (
    <div className="space-y-5 p-4 md:p-8">
      <ProSubHeader active="accounting" title="Accounting export" description="Journal entries for the accountant, part of Business" />
      <SetupCard icon={Crown} title="Business plan" help="Who can use the export" bodyClassName="space-y-1 text-sm">
        <p className="text-muted-foreground">People with a Business plan (and admins) see Export to accounting on trips, projects and the reports page. Everyone else sees it locked with a link to the Plans page.</p>
      </SetupCard>
      <SetupCard icon={FileSpreadsheet} title="Formats" help="The accounting programs people can pick" end={<HeaderChip>{PROGRAMS.length}</HeaderChip>} bodyClassName="divide-y space-y-0 p-0">
        <div className="divide-y" data-testid="accounting-formats">
        {PROGRAMS.map((p) => (
          <div key={p.id} className="px-4 py-3"><p className="text-[15px] font-bold">{p.name}</p><p className="text-[12.5px] text-muted-foreground">{p.sub}</p></div>
        ))}
        </div>
      </SetupCard>
    </div>
  );
}
