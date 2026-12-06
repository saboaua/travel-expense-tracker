"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Banknote, Layers, Settings2, Users } from "lucide-react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { cn } from "@/lib/utils";

const PARTS = [
  { href: "/admin/pro", label: "Plans", icon: Layers },
  { href: "/admin/pro/people", label: "People", icon: Users },
  { href: "/admin/pro/payments", label: "Payments", icon: Banknote },
  { href: "/admin/pro/settings", label: "Settings", icon: Settings2 },
] as const;

const isOn = (path: string, href: string) => (href === "/admin/pro" ? path === href || !PARTS.some((p) => p.href !== href && (path === p.href || path.startsWith(`${p.href}/`))) : path === href || path.startsWith(`${href}/`));

/** The four tabs of the Pro plan: a list on the left of a desktop, a row at the top of a phone. */
export function ProShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/admin/payments").then((r) => r.json()).then((j) => { if (live && Array.isArray(j.pending)) setWaiting(j.pending.length); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const link = (href: string, label: string, Icon: (typeof PARTS)[number]["icon"], cls: string, on: boolean) => (
    <Link key={href} href={href} aria-current={on ? "page" : undefined} data-testid={`pro-rail-${href.split("/").pop()}`} className={cn("flex min-h-11 items-center gap-2.5 rounded-xl border px-3.5 text-sm font-bold", cls, on ? "border-primary/40 bg-primary/10 text-primary" : "bg-card text-foreground/80 hover:bg-accent")}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{label}</span>
      {href.endsWith("payments") && waiting > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white">{waiting}</span>}
    </Link>
  );
  return (
    <div className={cn(PAGE_WIDTH.wide, "md:grid md:grid-cols-[14rem_minmax(0,1fr)]")}>
      <nav aria-label="Pro plan sections" className="hidden self-start pl-8 pt-8 md:sticky md:top-8 md:block" data-testid="pro-rail">
        <ul className="space-y-1.5">{PARTS.map(({ href, label, icon }) => <li key={href}>{link(href, label, icon, "", isOn(path, href))}</li>)}</ul>
      </nav>
      <nav aria-label="Pro plan sections" className="flex gap-2 overflow-x-auto px-4 pt-4 md:hidden" data-testid="pro-tabs">
        {PARTS.map(({ href, label, icon }) => link(href, label, icon, "shrink-0", isOn(path, href)))}
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
