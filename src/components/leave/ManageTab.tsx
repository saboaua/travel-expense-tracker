"use client";

import { useState } from "react";
import { Tabs } from "@/components/ui/tabs";
import { ExportPanel } from "@/components/leave/ExportPanel";
import { BusinessPanel } from "@/components/leave/BusinessPanel";
import { ClosuresTab } from "@/components/leave/ClosuresTab";
import { HolidaysTab } from "@/components/leave/HolidaysTab";
import { HistoryTab } from "@/components/leave/HistoryTab";
import { ImportTab } from "@/components/leave/ImportTab";
import { NoticesTab } from "@/components/leave/NoticesTab";
import { PeopleTab } from "@/components/leave/PeopleTab";
import { SettingsTab } from "@/components/leave/SettingsTab";
import { StaffTab } from "@/components/leave/StaffTab";
import { can } from "@/lib/leave/permissions";
import { sectionsFor } from "@/lib/leave/sections";
import type { OrgState } from "@/lib/leave/use-leave";

/** Everything the owner and HR set up, kept in one place so the main tabs stay few. HR sees the parts the owner switched on under Settings. */
export function ManageTab({ s }: { s: OrgState }) {
  // Export is for the owner, HR and anyone with Can export, so it shows even when no other part of Manage is open to them
  const open = sectionsFor(s.me?.role, s.org?.hr_sections).map((p) => ({ id: p.id as string, label: p.label as string }));
  const exportPart = s.me && can(s.me, "export") ? [{ id: "export", label: "Export" }] : [];
  const at = open.findIndex((p) => p.id === "import");
  const parts = at < 0 ? [...exportPart, ...open] : [...open.slice(0, at + 1), ...exportPart, ...open.slice(at + 1)];
  const businessPart = s.me?.role === "owner" ? [{ id: "business", label: "Business" }] : [];
  const all = [...businessPart, ...parts];
  const [pick, setPart] = useState<string>("people");
  const part = all.some((p) => p.id === pick) ? pick : all[0]?.id;
  if (!part) return <p className="rounded-2xl border bg-card p-4 text-sm" data-testid="leave-manage-none">The owner has not given you any part of Manage yet.</p>;
  return (
    <div className="space-y-3" data-testid="leave-manage">
      <Tabs options={all} value={part} onChange={setPart} label="Set up" chips semantics="group" />
      {part === "business" && <div className="max-w-2xl"><BusinessPanel s={s} /></div>}
      {part === "people" && <PeopleTab s={s} />}
      <div className={part === "people" ? undefined : "max-w-2xl"}>
      {part === "staff" && <StaffTab s={s} />}
      {part === "import" && <ImportTab s={s} />}
      {part === "holidays" && <HolidaysTab s={s} />}
      {part === "export" && <ExportPanel s={s} />}
      {part === "closures" && <ClosuresTab s={s} />}
      {part === "notices" && <NoticesTab s={s} />}
      {part === "history" && <HistoryTab s={s} />}
      {part === "settings" && <SettingsTab s={s} />}
      </div>
    </div>
  );
}
