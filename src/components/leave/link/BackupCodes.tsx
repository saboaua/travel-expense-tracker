"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SetupCard } from "@/components/ui/setup-card";
import { Switch } from "@/components/ui/switch";
import { CompanyHeader, Heading, StepBar } from "@/components/leave/link/LinkShell";
import { useCopy } from "@/components/leave/link/useCopy";
import { formatBackup } from "@/lib/leave/link-ui";

/** Step 2 of 2: the 8 one-time backup codes, shown once. Copy or share them, tick "I saved them", then continue. */
export function BackupCodes({ codes, org, logo, person, onDone }: { codes: string[]; org: string | null; logo: string | null; person: string | null; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const { copied, copy } = useCopy();
  const shown = codes.map(formatBackup);
  const text = shown.join("\n");
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  return (
    <>
      <CompanyHeader name={org} logo={logo} person={person} />
      <Heading chip="Step 2 of 2" title="Save your backup codes" sub="Your code app is working. These are your spare keys." />
      <StepBar step={2} />
      <SetupCard icon={KeyRound} title="Backup codes" help={`${shown.length} codes, one use each`} data-testid="link-backup">
        <ul className="grid grid-cols-2 gap-2" data-testid="backup-list">
          {shown.map((c) => <li key={c} className="rounded-xl border bg-muted/40 px-3 py-2.5 text-center font-mono text-sm font-bold tracking-wider">{c}</li>)}
        </ul>
        <div className={canShare ? "grid grid-cols-2 gap-2" : ""}>
          <Button variant="outline" block onClick={() => void copy(text)} data-testid="backup-copy">{copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}{copied ? "Copied" : "Copy all"}</Button>
          {canShare && <Button variant="outline" block onClick={() => void navigator.share({ title: "Backup codes", text }).catch(() => undefined)} data-testid="backup-share"><Share2 className="h-4 w-4" aria-hidden="true" />Share</Button>}
        </div>
        <p className="rounded-xl bg-muted p-3 text-xs leading-relaxed text-muted-foreground">Each code works once. Use one if you lose your phone, then ask HR to reset your code. Keep them somewhere safe, like a screenshot or password manager.</p>
      </SetupCard>
      <div className="flex items-center gap-2 rounded-2xl border bg-card pl-4 pr-1">
        <span className="flex-1 text-sm font-bold">I saved my backup codes</span>
        <Switch checked={saved} onChange={setSaved} label="I saved my backup codes" testId="backup-saved" />
      </div>
      <Button size="xl" block disabled={!saved} onClick={onDone} data-testid="backup-continue">I saved them, continue</Button>
    </>
  );
}
