"use client";

import { ProSubHeader } from "@/components/admin/ProSubHeader";
import { Embedded } from "@/components/admin/pro-embed";
import { TrialPart } from "@/components/admin/pro-parts/TrialPart";
import { AccountingPart } from "@/components/admin/pro-parts/AccountingPart";

/** The settings of the Pro plan that are rarely changed: the free month for new accounts, and the accounting formats. */
export default function ProSettingsPage() {
  return (
    <div className="space-y-6 p-4 md:p-8">
      <ProSubHeader active="settings" title="Settings" description="The free month for new accounts, and the accounting export" />
      <section className="space-y-3" aria-label="Free Pro month"><Embedded><TrialPart /></Embedded></section>
      <section className="space-y-3" aria-label="Accounting export"><Embedded><AccountingPart /></Embedded></section>
    </div>
  );
}
