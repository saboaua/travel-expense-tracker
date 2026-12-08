"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Copy, Check, ShieldCheck, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SetupCard } from "@/components/ui/setup-card";
import { Msg } from "@/components/leave/parts";
import { CodeBoxes } from "@/components/leave/link/CodeBoxes";
import { CompanyHeader, Heading, StepBar } from "@/components/leave/link/LinkShell";
import { startSetup, verifySetup, type SetupStart } from "@/components/leave/link/api";
import { useCopy } from "@/components/leave/link/useCopy";
import { cleanCode, formatSetupKey, isCodeComplete, triesLeftText, type CodeFailure } from "@/lib/leave/link-ui";
import { cn } from "@/lib/utils";

const Step = ({ n, title, help, children }: { n: number; title: string; help?: string; children?: React.ReactNode }) => (
  <div className="flex gap-3">
    <b aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm text-primary">{n}</b>
    <div className="min-w-0 flex-1 space-y-2"><div><div className="text-sm font-bold">{title}</div>{help && <div className="text-xs text-muted-foreground">{help}</div>}</div>{children}</div>
  </div>
);

/** Step 1 of 2 on the first visit: install a code app, scan the QR (or type the key), prove it works with the first 6-digit code. */
export function SetupCode({ token, org, logo, person, onVerified, onFailure }: { token: string; org: string | null; logo: string | null; person: string | null; onVerified: (backupCodes: string[]) => void; onFailure: (f: CodeFailure) => void }) {
  const [setup, setSetup] = useState<SetupStart | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const { copied, copy } = useCopy();

  const load = useCallback(async () => {
    setLoadError(null);
    const r = await startSetup(token);
    if (r.ok) return setSetup(r.data);
    if (r.kind === "throttled" || r.kind === "gone" || r.kind === "locked") return onFailure(r);
    setLoadError("Could not start the setup. Check your connection and try again.");
  }, [token, onFailure]);
  useEffect(() => { void load(); }, [load]);

  async function verify() {
    if (!isCodeComplete(code) || busy) return;
    setBusy(true); setError(null);
    const r = await verifySetup(token, code);
    setBusy(false);
    if (r.ok) return onVerified(r.data.backupCodes);
    if (r.kind === "throttled" || r.kind === "gone" || r.kind === "locked") return onFailure(r);
    setLeft(r.attemptsLeft);
    setError(r.kind === "wrong" ? "That code did not work. Check the time on your phone, then try the new code." : "Could not check the code. Check your connection and try again.");
    setCode("");
  }

  return (
    <>
      <CompanyHeader name={org} logo={logo} person={person} />
      <Heading chip="Step 1 of 2" title="Protect your time off" sub="Set up a code once so nobody else can use this link in your name." />
      <StepBar step={1} />
      <SetupCard icon={ShieldCheck} title="Set up your code app" help="Takes about two minutes" bodyClassName="space-y-5" data-testid="link-setup">
        <Step n={1} title="Install an authenticator app" help="Free on your phone. Google Authenticator or Microsoft Authenticator both work.">
          <div className="flex flex-wrap gap-2 text-xs font-semibold"><span className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1"><Smartphone className="h-3.5 w-3.5" aria-hidden="true" />Google Authenticator</span><span className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1"><Smartphone className="h-3.5 w-3.5" aria-hidden="true" />Microsoft Authenticator</span></div>
        </Step>
        <Step n={2} title="Scan this code with the app" help="Tap + in the app, then Scan a QR code.">
          {loadError ? (
            <div className="space-y-2"><Msg error={loadError} /><Button variant="outline" onClick={() => void load()}>Try again</Button></div>
          ) : !setup ? (
            <div className="h-44 w-44 animate-pulse rounded-xl bg-muted" role="status" aria-label="Preparing your code" />
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={176} height={176} className="h-44 w-44 rounded-xl border bg-white p-2" data-testid="setup-qr" />
              <Button variant="ghost" className="h-11 w-full justify-between px-3 text-sm font-semibold" onClick={() => setKeyOpen((o) => !o)} aria-expanded={keyOpen} data-testid="setup-key-toggle">
                <span>Can&apos;t scan? Type this key instead</span><ChevronDown className={cn("h-4 w-4 transition-transform", keyOpen && "rotate-180")} aria-hidden="true" />
              </Button>
              {keyOpen && (
                <div className="space-y-2" data-testid="setup-key">
                  <div className="flex items-center gap-2 rounded-xl border bg-muted/50 p-2 pl-3"><span className="min-w-0 flex-1 break-all font-mono text-sm font-bold tracking-wide">{formatSetupKey(setup.secret)}</span>
                    <Button variant="outline" size="sm" onClick={() => void copy(setup.secret.replace(/\s/g, ""))}>{copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}{copied ? "Copied" : "Copy"}</Button></div>
                  <p className="text-xs text-muted-foreground">Choose Enter a setup key. Account: {org ?? "your company"}. Type: time based.</p>
                </div>
              )}
            </>
          )}
        </Step>
        <Step n={3} title="Enter the 6-digit code" help="The app shows a new code every 30 seconds.">
          <div className="space-y-3">
            <CodeBoxes value={code} onChange={(v) => { setCode(cleanCode(v)); setError(null); }} onEnter={() => void verify()} bad={!!error} disabled={!setup} />
            {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" data-testid="setup-error">{error}{triesLeftText(left) ? ` ${triesLeftText(left)}.` : ""}</p>}
          </div>
        </Step>
      </SetupCard>
      <Button size="xl" block disabled={!setup || !isCodeComplete(code) || busy} onClick={() => void verify()} data-testid="setup-verify">{busy ? "Checking…" : "Verify and continue"}</Button>
      <p className="text-center text-xs text-muted-foreground">Your manager cannot see your code. Lose your phone? Ask HR to reset it.</p>
    </>
  );
}
