"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, LayoutGrid, ListChecks, CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { AddToHomeScreen } from "@/components/leave/link/AddToHomeScreen";
import { getData, type LinkData, type LinkState } from "@/components/leave/link/api";
import { HomeHeader } from "@/components/leave/link/LinkShell";
import { LinkApprovals, LinkHelp, LinkOverview, LinkTimeOff } from "@/components/leave/link/LinkTabs";
import { detectPlatform, installKey, readFlag, shouldOfferInstall, tabOf, writeFlag, type LinkTab } from "@/lib/leave/link-ui";

const store = () => window.localStorage;
const sr = (t: string) => <span className="sr-only">{t}</span>;
const OPTIONS = [
  { id: "overview", label: sr("Overview"), icon: LayoutGrid, iconTone: "travel" as const },
  { id: "timeoff", label: sr("Time off"), icon: CalendarClock, iconTone: "spend" as const },
  { id: "approvals", label: sr("Approvals"), icon: ListChecks, iconTone: "documents" as const },
  { id: "help", label: sr("Help"), icon: CircleHelp, iconTone: "help" as const },
];

/** The signed-in page: company bar, four icon tabs, and the Add to Home Screen popup once after the first sign-in. */
export function LinkHome({ token, state, justSignedIn, onSessionLost }: { token: string; state: LinkState; justSignedIn: boolean; onSessionLost: () => void }) {
  const [data, setData] = useState<LinkData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<LinkTab>("overview");
  const [install, setInstall] = useState(false);

  const load = useCallback(async () => {
    const r = await getData(token);
    if (r.ok) { setData(r.data); setFailed(false); return; }
    if (r.status === 401 || r.kind === "locked" || r.kind === "gone" || r.kind === "throttled") return onSessionLost();
    setFailed(true);
  }, [token, onSessionLost]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setTab(tabOf(window.location.hash)); }, []);
  useEffect(() => {
    if (!justSignedIn) return;
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints);
    if (shouldOfferInstall({ platform, standalone, seen: readFlag(installKey(token), store) })) setInstall(true);
  }, [justSignedIn, token]);
  const closeInstall = () => { writeFlag(installKey(token), store); setInstall(false); };
  const pick = (id: string) => { const t = tabOf(id); setTab(t); try { history.replaceState(null, "", `#${t}`); } catch { /* ignore */ } };
  const person = data?.person.name ?? state.person?.name ?? null;

  return (
    <div className="space-y-4" data-testid="link-home">
      <HomeHeader name={state.org?.name} logo={state.org?.logo} person={person} />
      <Tabs label="Your time off page" size="lg" fullWidth value={tab} onChange={pick} options={OPTIONS} testIdPrefix="link-tab" />
      {failed ? <div className="space-y-3 text-center"><p className="text-sm text-muted-foreground">Could not load your days. Check your connection.</p><Button onClick={() => void load()}>Try again</Button></div>
        : !data ? <div className="h-40 animate-pulse rounded-2xl bg-muted" role="status" aria-label="Loading" />
        : tab === "overview" ? <LinkOverview d={data} />
        : tab === "timeoff" ? <LinkTimeOff token={token} d={data} reload={load} onSessionLost={onSessionLost} />
        : tab === "approvals" ? <LinkApprovals d={data} />
        : <LinkHelp d={data} contact={state.contact} />}
      {install && <AddToHomeScreen platform={detectPlatform(navigator.userAgent, navigator.maxTouchPoints)} onClose={closeInstall} />}
    </div>
  );
}
