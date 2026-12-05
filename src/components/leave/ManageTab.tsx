"use client";

import { useState } from "react";
import { Tabs } from "@/components/ui/tabs";
import { HolidaysTab } from "@/components/leave/HolidaysTab";
import { HistoryTab } from "@/components/leave/HistoryTab";
import { NoticesTab } from "@/components/leave/NoticesTab";
import { PeopleTab } from "@/components/leave/PeopleTab";
import { SettingsTab } from "@/components/leave/SettingsTab";
import type { OrgState } from "@/lib/leave/use-leave";

const PARTS = [{ id: "people", label: "People" }, { id: "holidays", label: "Holidays" }, { id: "notices", label: "Notices" }, { id: "history", label: "History" }, { id: "settings", label: "Settings" }];

/** Everything the owner and HR set up, kept in one place so the main tabs stay few. */
export function ManageTab({ s }: { s: OrgState }) {
  const [part, setPart] = useState("people");
  return (
    <div className="space-y-3" data-testid="leave-manage">
      <Tabs options={PARTS} value={part} onChange={setPart} label="Set up" size="sm" fullWidth semantics="group" />
      {part === "people" && <PeopleTab s={s} />}
      {part === "holidays" && <HolidaysTab s={s} />}
      {part === "notices" && <NoticesTab s={s} />}
      {part === "history" && <HistoryTab s={s} />}
      {part === "settings" && <SettingsTab s={s} />}
    </div>
  );
}
