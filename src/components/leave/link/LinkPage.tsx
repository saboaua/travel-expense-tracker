"use client";

import { useCallback, useEffect, useState } from "react";
import { getState, type LinkState } from "@/components/leave/link/api";
import { BackupCodes } from "@/components/leave/link/BackupCodes";
import { CodePrompt } from "@/components/leave/link/CodePrompt";
import { LinkHome } from "@/components/leave/link/LinkHome";
import { LinkColumn } from "@/components/leave/link/LinkShell";
import { GoneScreen, LoadFailed, LockedScreen, ThrottledScreen } from "@/components/leave/link/LinkScreens";
import { SetupCode } from "@/components/leave/link/SetupCode";
import { screenFor, type CodeFailure } from "@/lib/leave/link-ui";

/** The one client page behind /l/<token>: asks the server which step this link is on and shows that screen. */
export function LinkPage({ token }: { token: string }) {
  const [state, setState] = useState<LinkState | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [throttled, setThrottled] = useState(false);
  const [failed, setFailed] = useState(false);
  const [justSignedIn, setJustSignedIn] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const r = await getState(token);
    if (r.ok) return setState(r.data);
    if (r.kind === "throttled") return setThrottled(true);
    if (r.kind === "gone") return setState({ step: "gone" });
    setFailed(true);
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  const step = (s: LinkState["step"]) => setState((p) => ({ ...(p ?? { step: s }), step: s }));
  const onFailure = useCallback((f: CodeFailure) => { if (f.kind === "locked") step("locked"); else if (f.kind === "gone") step("gone"); else if (f.kind === "throttled") setThrottled(true); }, []);
  const lost = useCallback(() => { setJustSignedIn(false); void load(); }, [load]);

  const screen = screenFor({ step: state?.step ?? null, backupCodes, throttled, failed });
  const org = state?.org?.name ?? null, logo = state?.org?.logo ?? null, person = state?.person?.name ?? null;

  return (
    <LinkColumn>
      {screen === "loading" ? <div className="h-48 animate-pulse rounded-2xl bg-muted" role="status" aria-label="Loading" />
        : screen === "gone" ? <GoneScreen />
        : screen === "throttled" ? <ThrottledScreen />
        : screen === "error" ? <LoadFailed onRetry={() => void load()} />
        : screen === "locked" ? <LockedScreen org={org} logo={logo} person={person} email={state?.contact?.email} />
        : screen === "setup" ? <SetupCode token={token} org={org} logo={logo} person={person} onVerified={(c) => { setBackupCodes(c); setJustSignedIn(true); }} onFailure={onFailure} />
        : screen === "backup" ? <BackupCodes codes={backupCodes ?? []} org={org} logo={logo} person={person} onDone={() => { setBackupCodes(null); step("ready"); }} />
        : screen === "code" ? <CodePrompt token={token} org={org} logo={logo} person={person} onSignedIn={() => { setJustSignedIn(true); step("ready"); }} onFailure={onFailure} />
        : state ? <LinkHome token={token} state={state} justSignedIn={justSignedIn} onSessionLost={lost} /> : null}
    </LinkColumn>
  );
}
