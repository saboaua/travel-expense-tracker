"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { personName } from "@/lib/leave/person";
import type { MemberRow } from "@/lib/leave/use-leave";

/** The inputs for a person's first name, last name and company number (the number belongs with the email). */
export function NameInputs({ id, first, last, number, onFirst, onLast, onNumber, disabled, firstHint, lastHint }: { id: string; first: string; last: string; number: string; onFirst: (v: string) => void; onLast: (v: string) => void; onNumber: (v: string) => void; disabled?: boolean; firstHint?: string; lastHint?: string }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Field id={`${id}-first`} label="First name"><Input id={`${id}-first`} autoComplete="off" maxLength={80} placeholder={firstHint} value={first} onChange={(e) => onFirst(e.target.value)} className="h-12" disabled={disabled} data-testid={`${id}-first`} /></Field>
        <Field id={`${id}-last`} label="Last name"><Input id={`${id}-last`} autoComplete="off" maxLength={80} placeholder={lastHint} value={last} onChange={(e) => onLast(e.target.value)} className="h-12" disabled={disabled} data-testid={`${id}-last`} /></Field>
      </div>
      <Field id={`${id}-number`} label="Company number"><Input id={`${id}-number`} autoComplete="off" maxLength={40} value={number} onChange={(e) => onNumber(e.target.value)} placeholder="Employee or payroll number" className="h-12" disabled={disabled} data-testid={`${id}-number`} /></Field>
    </>
  );
}

/** Edit and save one person's name and company number. */
export function EditIdentity({ m, may, onSaved, onError }: { m: MemberRow; may: boolean; onSaved: (msg: string) => Promise<void>; onError: (m: string | null) => void }) {
  const [first, setFirst] = useState(m.first_name ?? "");
  const [last, setLast] = useState(m.last_name ?? "");
  const [number, setNumber] = useState(m.company_number ?? "");
  const [busy, setBusy] = useState(false);
  const changed = first.trim() !== (m.first_name ?? "") || last.trim() !== (m.last_name ?? "") || number.trim() !== (m.company_number ?? "");
  const save = async () => {
    setBusy(true); onError(null);
    const r = await createClient().rpc("leave_set_person", { p_member: m.id, p_first: first, p_last: last, p_number: number });
    setBusy(false);
    if (r.error) return onError(leaveMessage(leaveCode(r.error.message)));
    await onSaved(`Saved the details for ${personName({ ...m, first_name: first.trim(), last_name: last.trim() })}.`);
  };
  return (
    <section className="space-y-3" aria-labelledby={`pf-h-${m.id}`}>
      <div><h3 id={`pf-h-${m.id}`} className="text-sm font-extrabold">Name and company number</h3><p className="text-xs text-muted-foreground">{m.email}</p></div>
      <p className="text-xs text-muted-foreground" data-testid="pf-hint">{m.profile_first || m.profile_last ? "This person has a name on their profile, so that is the name shown. What you type here is used only for a part their profile leaves empty." : "Shown until the person adds their own name on their profile."}</p>
      <NameInputs id={`pf-${m.id}`} first={first} last={last} number={number} onFirst={setFirst} onLast={setLast} onNumber={setNumber} disabled={!may} firstHint={m.profile_first ?? undefined} lastHint={m.profile_last ?? undefined} />
      <Button variant="outline" className="h-11 w-full" disabled={busy || !may || !changed} onClick={() => void save()} data-testid="pf-save">Save name and number</Button>
    </section>
  );
}
