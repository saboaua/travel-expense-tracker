"use client";

import { useState } from "react";
import { Tabs } from "@/components/ui/tabs";
import { ClosuresTab } from "@/components/leave/ClosuresTab";
import { HolidaysTab } from "@/components/leave/HolidaysTab";
import { HistoryTab } from "@/components/leave/HistoryTab";
import { ImportTab } from "@/components/leave/ImportTab";
import { NoticesTab } from "@/components/leave/NoticesTab";
import { PeopleTab } from "@/components/leave/PeopleTab";
import { SettingsTab } from "@/components/leave/SettingsTab";
import { StaffTab } from "@/components/leave/StaffTab";
import { sectionsFor, type SectionId } from "@/lib/leave/sections";
import type { OrgState } from "@/lib/leave/use-leave";

/** Everything the owner and HR set up, kept in one place so the main tabs stay few. HR sees the parts the owner switched on under Settings. */
export function ManageTab({ s }: { s: OrgState }) {
  const parts = sectionsFor(s.me?.role, s.org?.hr_sections).map((p) => ({ id: p.id, label: p.label }));
  const [pick, setPart] = useState<SectionId>("people");
  const part = parts.some((p) => p.id === pick) ? pick : parts[0]?.id;
  if (!part) return <p className="rounded-2xl border bg-card p-4 text-sm" data-testid="leave-manage-none">The owner has not given you any part of Manage yet.</p>;
  return (
    <div className="space-y-3" data-testid="leave-manage">
      <Tabs options={parts} value={part} onChange={(v) => setPart(v as SectionId)} label="Set up" chips semantics="group" />
      {part === "people" && <PeopleTab s={s} />}
      {part === "staff" && <StaffTab s={s} />}
      {part === "import" && <ImportTab s={s} />}
      {part === "holidays" && <HolidaysTab s={s} />}
      {part === "closures" && <ClosuresTab s={s} />}
      {part === "notices" && <NoticesTab s={s} />}
      {part === "history" && <HistoryTab s={s} />}
      {part === "settings" && <SettingsTab s={s} />}
    </div>
  );
}
