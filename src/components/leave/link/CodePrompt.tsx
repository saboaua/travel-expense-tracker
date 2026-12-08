"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CodeBoxes } from "@/components/leave/link/CodeBoxes";
import { CompanyHeader, Heading, PlainCard } from "@/components/leave/link/LinkShell";
import { submitCode } from "@/components/leave/link/api";
import { cleanCode, formatBackup, isBackupComplete, isCodeComplete, triesLeftText, type CodeFailure } from "@/lib/leave/link-ui";
import { AlertCircle } from "lucide-react";

/** Later visits: the 6 boxes, a tries-left chip after a wrong code, and a way in with a backup code. */
export function CodePrompt({ token, org, logo, person, onSignedIn, onFailure }: { token: string; org: string | null; logo: string | null; person: string | null; onSignedIn: () => void; onFailure: (f: CodeFailure) => void }) {
  const [mode, setMode] = useState<"code" | "backup">("code");
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [backupLeft, setBackupLeft] = useState<number | null>(null);
  const isBackup = mode === "backup";
  const ready = isBackup ? isBackupComplete(backup) : isCodeComplete(code);

  async function go() {
    if (!ready || busy) return;
    setBusy(true); setError(null);
    const r = await submitCode(token, isBackup ? { backup: formatBackup(backup) } : { code });
    setBusy(false);
    if (r.ok) { setBackupLeft(typeof r.data?.backupLeft === "number" ? r.data.backupLeft : null); return onSignedIn(); }
    if (r.kind === "locked" || r.kind === "throttled" || r.kind === "gone") return onFailure(r);
    setLeft(r.attemptsLeft);
    setError(r.kind === "wrong" ? (isBackup ? "That backup code did not work. Check it and try again." : "That code did not work. Check the time on your phone, then try the new code.") : "Could not check the code. Check your connection and try again.");
    if (!isBackup) setCode("");
  }
  const switchTo = (m: "code" | "backup") => { setMode(m); setError(null); setCode(""); setBackup(""); };
  const tries = triesLeftText(left);
  void backupLeft;

  return (
    <>
      <CompanyHeader name={org} logo={logo} person={person} />
      <Heading title={isBackup ? "Use a backup code" : "Enter your code"} sub={isBackup ? "Type one of the 8 codes you saved. Each one works only once." : `Open your authenticator app and type the 6-digit code for ${org ?? "your company"}.`} />
      <PlainCard className="flex flex-col items-center gap-4 p-4 text-center" data-testid="link-code">
        {isBackup ? (
          <Input value={backup} onChange={(e) => { setBackup(formatBackup(e.target.value)); setError(null); }} onKeyDown={(e) => { if (e.key === "Enter") void go(); }} autoFocus autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-label="Backup code" placeholder="XXXX-XXXX" className="h-14 text-center font-mono text-lg tracking-[0.12em]" data-testid="backup-input" />
        ) : (
          <CodeBoxes value={code} onChange={(v) => { setCode(cleanCode(v)); setError(null); }} onEnter={() => void go()} bad={!!error} disabled={busy} />
        )}
        {error && <p role="alert" className="flex w-full items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-left text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" data-testid="code-error"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</p>}
        {tries && <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="code-tries">{tries}</span>}
        <Button block size="xl" disabled={!ready || busy} onClick={() => void go()} data-testid="code-continue">{busy ? "Checking…" : "Continue"}</Button>
        <Button variant="link" onClick={() => switchTo(isBackup ? "code" : "backup")} data-testid="code-switch">{isBackup ? "Back to the app code" : "Use a backup code"}</Button>
      </PlainCard>
      <p className="text-center text-xs text-muted-foreground">Lost your phone? Ask HR to reset your code.</p>
    </>
  );
}
