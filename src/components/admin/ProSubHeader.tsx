"use client";

import { Banknote, Crown, Layers, Settings2, Users, type LucideIcon } from "lucide-react";
import { BackLink } from "@/components/ui/page-header";
import { AdminTitle } from "@/components/admin/AdminTitle";
import { useProEmbed } from "@/components/admin/pro-embed";
import { ProTabs } from "@/app/(dashboard)/admin/pro/ProRail";

export type ProPart = "plans" | "people" | "payments" | "settings" | "business" | "plan_features" | "grandfather" | "limits" | "trial" | "accounting";

const ICON: Partial<Record<ProPart, LucideIcon>> = { plans: Layers, people: Users, payments: Banknote, settings: Settings2 };

/** The top of every Pro plan sub page: back to Admin, the page title, and the four Pro tabs. Inside a popup on the Plans tab it shows nothing, because the popup has the title. */
export function ProSubHeader({ active, title, description }: { active?: ProPart; title: string; description: string }) {
  if (useProEmbed()) return null;
  return (
    <>
      <BackLink href="/admin/settings">Admin</BackLink>
      <AdminTitle title={title} sub={description} icon={(active && ICON[active]) || Crown} tone="badges" />
      <ProTabs />
    </>
  );
}
