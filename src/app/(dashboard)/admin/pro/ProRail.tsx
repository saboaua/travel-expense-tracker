"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Banknote, Layers, Settings2, Users } from "lucide-react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { Tabs } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

const PARTS = [
  { href: "/admin/pro", label: "Plans", icon: Layers },
  { href: "/admin/pro/people", label: "People", icon: Users },
  { href: "/admin/pro/payments", label: "Payments", icon: Banknote },
  { href: "/admin/pro/settings", label: "Settings", icon: Settings2 },
] as const;

const isOn = (path: string, href: string) => (href === "/admin/pro" ? path === href || !PARTS.some((p) => p.href !== href && (path === p.href || path.startsWith(`${p.href}/`))) : path === href || path.startsWith(`${href}/`));

/** The four tabs of the Pro plan, as the shared icon tabs. Each Pro page shows them under its title. */
export function ProTabs() {
  const path = usePathname();
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/admin/payments").then((r) => r.json()).then((j) => { if (live && Array.isArray(j.pending)) setWaiting(j.pending.length); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const key = (href: string) => href.split("/").pop()!; // pro, people, payments, settings
  const on = key(PARTS.find((p) => isOn(path, p.href))?.href ?? "/admin/pro");
  return (
    <div data-testid="pro-rail">
      <Tabs
        semantics="nav"
        label="Pro plan sections"
        fullWidth
        value={on}
        testIdPrefix="pro-rail"
        options={PARTS.map(({ href, label, icon }) => ({ id: key(href), label, icon, href, ...(href.endsWith("payments") && waiting > 0 ? { count: waiting, badge: true } : {}) }))}
      />
    </div>
  );
}

/** The width of the Pro plan pages. */
export function ProShell({ children }: { children: React.ReactNode }) {
  return <div className={cn(PAGE_WIDTH.wide)}><div className="min-w-0">{children}</div></div>;
}
