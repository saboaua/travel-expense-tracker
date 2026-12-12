"use client";

import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field } from "@/components/leave/parts";
import { CURRENCIES } from "@/lib/currencies";

export type Details = { phone: string; email: string; address: string; pay: string; currency: string };
export const emptyDetails = (): Details => ({ phone: "", email: "", address: "", pay: "", currency: "AWG" });
export const emailProblem = (email: string) => (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? "That email address does not look right." : null);

/** The business details printed on invoices and the booking page. One set of fields for the start wizard, Manage → Business and the invoice screen. */
export function DetailsFields({ v, set, id, pay = true }: { v: Details; set: (patch: Partial<Details>) => void; id: string; pay?: boolean }) {
  return (
    <>
      <Field id={`${id}-phone`} label="Phone or WhatsApp"><Input id={`${id}-phone`} type="tel" value={v.phone} maxLength={40} onChange={(e) => set({ phone: e.target.value })} className="h-12" data-testid={`${id}-phone`} /></Field>
      <Field id={`${id}-email`} label="Email"><Input id={`${id}-email`} type="email" value={v.email} maxLength={160} onChange={(e) => set({ email: e.target.value })} className="h-12" data-testid={`${id}-email`} /></Field>
      <Field id={`${id}-address`} label="Address"><Input id={`${id}-address`} value={v.address} maxLength={200} onChange={(e) => set({ address: e.target.value })} className="h-12" data-testid={`${id}-address`} /></Field>
      {pay && <Field id={`${id}-pay`} label="How clients pay"><Textarea id={`${id}-pay`} value={v.pay} maxLength={500} onChange={(e) => set({ pay: e.target.value })} placeholder="Bank transfer to Aruba Bank 123456, or cash on the day." data-testid={`${id}-pay`} /></Field>}
      <Field id={`${id}-cur`} label="Usual currency"><Select id={`${id}-cur`} value={v.currency} onChange={(e) => set({ currency: e.target.value })} className="h-12" data-testid={`${id}-cur`}>{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}</Select></Field>
    </>
  );
}
