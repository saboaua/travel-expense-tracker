"use client";

import { CalendarRange } from "lucide-react";
import { Tabs } from "@/components/ui/tabs";

/** The year switch of the Business reports page. A client component, because the server page cannot hand an icon component to Tabs. */
export function YearTabs({ years, year, currentYear }: { years: number[]; year: number; currentYear: number }) {
  return <Tabs semantics="nav" label="Report year" value={String(year)} options={years.map((y) => ({ id: String(y), label: String(y), icon: CalendarRange, href: y === currentYear ? "/reports" : `/reports?year=${y}` }))} />;
}
