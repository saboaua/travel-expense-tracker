"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Msg } from "@/components/leave/parts";
import { DetailsFields, emailProblem, type Details } from "@/components/jobs/DetailsFields";
import { createClient } from "@/lib/supabase/client";
import { jobsMessage } from "@/lib/jobs/jobs";
import type { OrgRow } from "@/lib/leave/use-leave";

/** What is printed on every invoice and receipt, besides the logo: how to reach the business and how clients pay. Only the owner changes it. */
export function DetailsSheet({ org, onClose, onSaved }: { org: OrgRow; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Details>({ phone: org.contact_phone ?? "", email: org.contact_email ?? "", address: org.contact_address ?? "", pay: org.pay_instructions ?? "", currency: org.currency ?? "AWG" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const bad = emailProblem(d.email);
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const r = await createClient().rpc("jobs_set_profile", { p_org: org.id, p_phone: d.phone, p_email: d.email, p_address: d.address, p_pay: d.pay, p_currency: d.currency });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    onSaved();
  }
  return (
    <BottomSheet title="Business details" onClose={onClose} testId="details-sheet" tall>
      <form onSubmit={save} className="space-y-3" data-testid="details-form">
        <p className="text-sm text-muted-foreground">Printed on your invoices and receipts, next to your logo.</p>
        <Msg error={error} testId="details" />
        <DetailsFields id="bd" v={d} set={(p) => setD((c) => ({ ...c, ...p }))} />
        <div className="flex gap-2 pt-1"><Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="bd-save">Save details</Button></div>
      </form>
    </BottomSheet>
  );
}
