"use client";

import { useRef, useState } from "react";
import { ImageUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Msg, Panel } from "@/components/leave/parts";
import { OrgLogo } from "@/components/leave/OrgLogo";
import { createClient } from "@/lib/supabase/client";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { LOGO_TYPES, logoFileProblem, makeLogo } from "@/lib/leave/logo";
import type { OrgState } from "@/lib/leave/use-leave";

/** The business logo: a dashed "Add your logo" area, or the logo with Change and Remove. Only the owner sees it. */
export function LogoPanel({ s }: { s: OrgState }) {
  const org = s.org!;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function save(logo: string | null, done: string) {
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().rpc("leave_set_logo", { p_org: org.id, p_logo: logo });
    setBusy(false);
    if (r.error) return setError(leaveMessage(leaveCode(r.error.message)));
    setNote(done);
    await s.reload();
  }
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const problem = logoFileProblem(file);
    if (problem) return setError(problem);
    setBusy(true); setError(null); setNote(null);
    try { await save(await makeLogo(file), "Logo saved."); }
    catch (err) { setBusy(false); setError(err instanceof Error ? err.message : "Could not use that picture."); }
  }

  return (
    <Panel icon={ImageUp} title="Company logo" hint="Shown beside the business name. PNG, JPG or WebP, up to 2 MB.">
      <Msg error={error} note={note} testId="logo" />
      <input ref={input} type="file" accept={LOGO_TYPES.join(",")} className="sr-only" tabIndex={-1} onChange={(e) => void pick(e)} data-testid="logo-file" aria-label="Choose a logo" />
      {org.logo ? (
        <div className="flex items-center gap-3">
          <OrgLogo logo={org.logo} size="lg" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => input.current?.click()} data-testid="logo-change">Change</Button>
            <Button type="button" variant="outline" className="h-11 text-red-700 dark:text-red-300" disabled={busy} onClick={() => void save(null, "Logo removed.")} data-testid="logo-remove">Remove</Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="ghost" disabled={busy} onClick={() => input.current?.click()} className="h-auto w-full flex-col gap-1.5 whitespace-normal rounded-xl border-[1.5px] border-dashed border-muted-foreground/40 p-5 text-center font-normal md:h-auto" data-testid="logo-add">
          <ImageUp className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
          <span className="text-sm font-semibold">{busy ? "Saving…" : "Add your logo"}</span>
          <span className="text-xs text-muted-foreground">PNG, JPG or WebP, up to 2 MB</span>
        </Button>
      )}
    </Panel>
  );
}
