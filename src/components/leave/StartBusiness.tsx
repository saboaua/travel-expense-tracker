"use client";

import Link from "next/link";
import { useState } from "react";
import { Crown } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { COUNTRIES } from "@/lib/holidays/countries";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";

/** Start a business: the free plan has one, a Business Pro plan adds more. A business holds its vacation and sick leave and its work schedule. Used wherever a business can be started. */
export function StartBusiness({ canStart, onClose, onCreated }: { canStart: boolean; onClose: () => void; onCreated: () => void | Promise<void> }) {
  const [name, setName] = useState("");
  const [country, setCountry] = useState("AW");
  const [onSchedule, setOnSchedule] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return setError("Enter a name for the business.");
    setBusy(true); setError(null);
    const r = await createClient().rpc("leave_create_org", { p_name: n, p_country: country, p_on_schedule: onSchedule });
    setBusy(false);
    if (r.error) return setError(leaveMessage(leaveCode(r.error.message)));
    await onCreated();
    onClose();
  }

  return (
    <BottomSheet title="Start a business" onClose={onClose} testId="leave-create-sheet">
      <p className="mb-3 text-sm text-muted-foreground">{canStart ? "You become its owner. Then add your people by email. It comes with vacation and sick leave and a work schedule." : "The free plan has one business. A Business Pro plan adds more."}</p>
      {canStart ? (
        <form onSubmit={create} className="space-y-3" data-testid="leave-create">
          <Msg error={error} />
          <Field id="leave-name" label="Business name"><Input id="leave-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="leave-name" /></Field>
          <Field id="leave-country" label="Country for national holidays"><Select id="leave-country" value={country} onChange={(e) => setCountry(e.target.value)} className="h-12">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
          <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={onSchedule} onChange={(e) => setOnSchedule(e.target.checked)} className="h-5 w-5" data-testid="leave-me-on" /> Include me on the schedule</label>
          <Button type="submit" className="h-11 w-full" disabled={busy} data-testid="leave-create-btn">Create business</Button>
        </form>
      ) : (
        <div className="space-y-3 text-sm" data-testid="leave-upgrade">
          <p className="leading-relaxed">The free plan has one business. To start another, get a Business Pro plan. It covers all your businesses, with more people in each.</p>
          <Link href="/business/leave/plans" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-bold text-primary-foreground" data-testid="leave-upgrade-btn"><Crown className="h-4 w-4" aria-hidden="true" />See Business Pro plans</Link>
        </div>
      )}
    </BottomSheet>
  );
}
