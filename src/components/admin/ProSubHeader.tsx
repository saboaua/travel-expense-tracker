"use client";

import { BackLink, PageHeader } from "@/components/ui/page-header";
import { useProEmbed } from "@/components/admin/pro-embed";

export type ProPart = "plans" | "people" | "payments" | "settings" | "business" | "plan_features" | "grandfather" | "limits" | "trial" | "accounting";

/** The top of every Pro plan sub page: back to the Plans tab, and the page title. Inside a popup on the Plans tab it shows nothing, because the popup has the title. */
export function ProSubHeader({ title, description }: { active?: ProPart; title: string; description: string }) {
  if (useProEmbed()) return null;
  return (
    <>
      <BackLink href="/admin/pro">Plans</BackLink>
      <PageHeader title={title} description={description} />
    </>
  );
}
