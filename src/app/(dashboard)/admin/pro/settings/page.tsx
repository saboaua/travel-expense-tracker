"use client";

import { BackLink, PageHeader } from "@/components/ui/page-header";
import { Embedded } from "@/components/admin/pro-embed";
import ProTrialPage from "../trial/page";
import ProAccountingPage from "../accounting/page";

/** The settings of the Pro plan that are rarely changed: the free month for new accounts, and the accounting formats. */
export default function ProSettingsPage() {
  return (
    <div className="space-y-8 p-4 md:p-8">
      <BackLink href="/admin/pro">Plans</BackLink>
      <PageHeader title="Settings" description="The free month for new accounts, and the accounting export" />
      <section className="space-y-3" aria-labelledby="set-trial"><h2 id="set-trial" className="text-lg font-extrabold">Free Pro month</h2><Embedded><ProTrialPage /></Embedded></section>
      <section className="space-y-3" aria-labelledby="set-acc"><h2 id="set-acc" className="text-lg font-extrabold">Accounting export</h2><Embedded><ProAccountingPage /></Embedded></section>
    </div>
  );
}
