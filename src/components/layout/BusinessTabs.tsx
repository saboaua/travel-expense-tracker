"use client";

import { usePathname } from "next/navigation";
import { FileText, FolderKanban, LayoutGrid, Plane } from "lucide-react";
import { Tabs } from "@/components/ui/tabs";
import { PageTitle } from "@/components/layout/PageTitle";
import type { IconTone } from "@/lib/icon-tones";
import type { LucideIcon } from "lucide-react";
import { useAccess } from "@/lib/use-access";

/** The title of the Business area, like the Personal page has: shown above the Trips / Projects / Reports switch. */
// A server page cannot hand an icon component to this client component, so it names its section and the icon and tone are picked here
const SECTION: Record<"trips" | "projects" | "reports", { icon: LucideIcon; tone: IconTone }> = { trips: { icon: Plane, tone: "travel" }, projects: { icon: FolderKanban, tone: "projects" }, reports: { icon: FileText, tone: "reports" } };

export function BusinessHeader({ title = "Trips", description = "Plan business trips, track their expenses and export your travel reports.", section, icon = Plane, tone = "travel", chips, actions }: { title?: string; description?: string; section?: "trips" | "projects" | "reports"; icon?: LucideIcon; tone?: IconTone; chips?: React.ReactNode; actions?: React.ReactNode }) {
  const look = section ? SECTION[section] : { icon, tone };
  return <PageTitle title={title} sub={description} icon={look.icon} tone={look.tone} chips={chips} actions={actions} />;
}

/**
 * Switch between the business sections (Overview, Trips, Projects, Reports), with the page's main action beside it (below it on a phone).
 * `title` and `description` name the section for screen readers: the visible heading is the name of the section (Trips, Projects or Business reports).
 */
export function BusinessTabs({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  const pathname = usePathname();
  const { perms, loaded } = useAccess(pathname);
  const tabs = [
    { href: "/business", label: "Overview", icon: LayoutGrid, iconTone: "travel" as const, on: perms.has("trips") || perms.has("reports") || perms.has("leave") },
    { href: "/trips", label: "Trips", icon: Plane, iconTone: "travel" as const, on: perms.has("trips") },
    { href: "/projects", label: "Projects", icon: FolderKanban, iconTone: "projects" as const, on: perms.has("trips") },
    { href: "/reports", label: "Reports", icon: FileText, iconTone: "reports" as const, on: perms.has("reports") },
  ].filter((t) => t.on);

  const active = tabs.find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`));
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Reserve the height while the role loads so the page does not jump; nothing to switch with only one section */}
        {!loaded ? <div className="h-14" aria-hidden="true" /> : tabs.length < 2 ? <span /> : (
          <Tabs semantics="nav" label="Business sections" size="lg" value={active?.href ?? ""} options={tabs.map((t) => ({ id: t.href, label: t.label, icon: t.icon, iconTone: t.iconTone, href: t.href }))} />
        )}
        {actions && <div className="flex flex-wrap items-center gap-3 [&>*]:max-sm:w-full">{actions}</div>}
      </div>
      <h2 className="sr-only">{title}{description ? `: ${description}` : ""}</h2>
    </>
  );
}
