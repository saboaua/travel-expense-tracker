"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { CURRENCIES } from "@/lib/currencies";
import { jobsMessage } from "@/lib/jobs/jobs";
import type { OrgRow } from "@/lib/leave/use-leave";

/** What is printed on every invoice and receipt, besides the logo: how to reach the business and how clients pay. Only the owner changes it. */
export function DetailsSheet({ org, onClose, onSaved }: { org: OrgRow; onClose: () => void; onSaved: () => void }) {
  const [phone, setPhone] = useState(org.contact_phone ?? "");
  const [email, setEmail] = useState(org.contact_email ?? "");
  const [address, setAddress] = useState(org.contact_address ?? "");
  const [pay, setPay] = useState(org.pay_instructions ?? "");
  const [currency, setCurrency] = useState(org.currency ?? "AWG");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("That email address does not look right.");
    setBusy(true); setError(null);
    const r = await createClient().rpc("jobs_set_profile", { p_org: org.id, p_phone: phone, p_email: email, p_address: address, p_pay: pay, p_currency: currency });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    onSaved();
  }
  return (
    <BottomSheet title="Business details" onClose={onClose} testId="details-sheet" tall>
      <form onSubmit={save} className="space-y-3" data-testid="details-form">
        <p className="text-sm text-muted-foreground">Printed on your invoices and receipts, next to your logo.</p>
        <Msg error={error} testId="details" />
        <Field id="bd-phone" label="Phone or WhatsApp"><Input id="bd-phone" type="tel" value={phone} maxLength={40} onChange={(e) => setPhone(e.target.value)} className="h-12" data-testid="bd-phone" /></Field>
        <Field id="bd-email" label="Email"><Input id="bd-email" type="email" value={email} maxLength={160} onChange={(e) => setEmail(e.target.value)} className="h-12" data-testid="bd-email" /></Field>
        <Field id="bd-address" label="Address"><Input id="bd-address" value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} className="h-12" data-testid="bd-address" /></Field>
        <Field id="bd-pay" label="How clients pay"><Textarea id="bd-pay" value={pay} maxLength={500} onChange={(e) => setPay(e.target.value)} placeholder="Bank transfer to Aruba Bank 123456, or cash on the day. Send your proof of payment by WhatsApp." data-testid="bd-pay" /></Field>
        <Field id="bd-cur" label="Usual currency"><Select id="bd-cur" value={currency} onChange={(e) => setCurrency(e.target.value)} className="h-12" data-testid="bd-cur">{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}</Select></Field>
        <div className="flex gap-2 pt-1"><Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="bd-save">Save details</Button></div>
      </form>
    </BottomSheet>
  );
}
