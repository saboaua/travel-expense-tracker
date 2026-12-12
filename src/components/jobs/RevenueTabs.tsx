"use client";

import { useState } from "react";
import { Tabs } from "@/components/ui/tabs";
import { RevenuePanel } from "@/components/jobs/RevenuePanel";
import { TimePanel } from "@/components/jobs/TimePanel";
import type { Invoice } from "@/lib/jobs/invoice";
import type { JobClient } from "@/lib/jobs/jobs";
import type { OrgRow } from "@/lib/leave/use-leave";

/** The numbers of the business: the month's money, and how long jobs take. */
export function RevenueTabs({ org, clients, invoices }: { org: OrgRow; clients: JobClient[]; invoices: Invoice[] }) {
  const [view, setView] = useState<"money" | "time">("money");
  return (
    <div className="space-y-3">
      <Tabs label="Numbers" semantics="group" size="sm" fullWidth value={view} onChange={(v) => setView(v as "money" | "time")} testIdPrefix="numbers" options={[{ id: "money", label: "Money" }, { id: "time", label: "Time" }]} />
      {view === "money" ? <RevenuePanel org={org} clients={clients} invoices={invoices} /> : <TimePanel orgId={org.id} trade={org.trade ?? null} />}
    </div>
  );
}
