"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Crown, ImageUp } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { DetailsFields, emailProblem, emptyDetails, type Details } from "@/components/jobs/DetailsFields";
import { TradePicker } from "@/components/jobs/TradePicker";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { COUNTRIES } from "@/lib/holidays/countries";
import { LEAVE_ONLY, seedFields, templateOf, type SeedDb } from "@/lib/jobs/templates";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import { LOGO_TYPES, logoFileProblem, makeLogo } from "@/lib/leave/logo";
import { cn } from "@/lib/utils";

const STEPS = ["Type", "About", "Team", "Review"] as const;

/**
 * Start a business in four steps: what it does, how to reach it, who is on it, and a review of what it comes with.
 * Everything (the kind of work, the details printed on invoices, the finish form, the logo) belongs to the business from the first minute.
 * The free plan has one business; a Business Pro plan adds more.
 */
export function StartBusiness({ canStart, onClose, onCreated }: { canStart: boolean; onClose: () => void; onCreated: () => void | Promise<void> }) {
  const [step, setStep] = useState(0);
  const [trade, setTrade] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [d, setD] = useState<Details>(emptyDetails());
  const [logo, setLogo] = useState<string | null>(null);
  const [country, setCountry] = useState("AW");
  const [onSchedule, setOnSchedule] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const tmpl = templateOf(trade);

  function next() {
    setError(null);
    if (step === 0 && !trade) return setError("Choose what your business does.");
    if (step === 1) {
      if (!name.replace(/\s+/g, " ").trim()) return setError("Enter a name for the business.");
      const bad = emailProblem(d.email);
      if (bad) return setError(bad);
    }
    setStep((n) => Math.min(n + 1, STEPS.length - 1));
  }
  async function pickLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const problem = logoFileProblem(f);
    if (problem) return setError(problem);
    try { setLogo(await makeLogo(f)); setError(null); } catch (err) { setError(err instanceof Error ? err.message : "Could not use that picture."); }
  }
  async function create() {
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) { setStep(1); return setError("Enter a name for the business."); }
    setBusy(true); setError(null);
    const db = createClient();
    const r = await db.rpc("leave_start_business", { p_name: n, p_country: country, p_on_schedule: onSchedule, p_trade: trade && trade !== LEAVE_ONLY ? trade : null, p_phone: d.phone, p_email: d.email, p_address: d.address, p_currency: d.currency });
    if (r.error || typeof r.data !== "string") { setBusy(false); return setError(leaveMessage(leaveCode(r.error?.message ?? ""))); }
    // The business exists now. The logo and the finish form are extras: if either fails, the owner adds it in Manage → Business.
    if (logo) await db.rpc("leave_set_logo", { p_org: r.data, p_logo: logo });
    if (trade && trade !== LEAVE_ONLY) await seedFields(db as unknown as SeedDb, r.data, trade);
    setBusy(false);
    await onCreated();
    onClose();
  }

  if (!canStart) {
    return (
      <BottomSheet title="Start a business" onClose={onClose} testId="leave-create-sheet">
        <p className="mb-3 text-sm text-muted-foreground">The free plan has one business. A Business Pro plan adds more.</p>
        <div className="space-y-3 text-sm" data-testid="leave-upgrade">
          <p className="leading-relaxed">The free plan has one business. To start another, get a Business Pro plan. It covers all your businesses, with more people in each.</p>
          <Link href="/business/leave/plans" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-bold text-primary-foreground" data-testid="leave-upgrade-btn"><Crown className="h-4 w-4" aria-hidden="true" />See Business Pro plans</Link>
        </div>
      </BottomSheet>
    );
  }

  return (
    <BottomSheet title="Start a business" onClose={onClose} testId="leave-create-sheet" tall>
      <div className="space-y-3" data-testid="leave-create">
        <ol className="flex gap-1.5" aria-label={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`}>
          {STEPS.map((label, i) => <li key={label} className="min-w-0 flex-1" aria-current={i === step ? "step" : undefined}><span className={cn("block h-1.5 rounded-full", i <= step ? "bg-primary" : "bg-muted")} /><span className={cn("mt-1 block truncate text-xs", i === step ? "font-bold" : "text-muted-foreground")}>{label}</span></li>)}
        </ol>
        <Msg error={error} />

        {step === 0 && (
          <>
            <p className="text-sm text-muted-foreground">What does your business do? This sets up the jobs, forms and clients for you. You can change it later in Manage.</p>
            <TradePicker value={trade} onChange={(id) => { setTrade(id); setError(null); }} />
            {tmpl && <div className="rounded-xl bg-muted/50 p-3 text-sm" data-testid="leave-template"><b className="block">{tmpl.trade.label} comes with</b><ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">{tmpl.lines.map((l) => <li key={l}>{l}</li>)}</ul></div>}
          </>
        )}

        {step === 1 && (
          <>
            <p className="text-sm text-muted-foreground">Your clients see this on invoices and your booking page.</p>
            <Field id="leave-name" label="Business name"><Input id="leave-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="leave-name" /></Field>
            <DetailsFields id="sb" v={d} set={(p) => setD((c) => ({ ...c, ...p }))} pay={false} />
            <input ref={file} type="file" accept={LOGO_TYPES.join(",")} className="sr-only" tabIndex={-1} onChange={(e) => void pickLogo(e)} aria-label="Choose a logo" data-testid="sb-logo-file" />
            <div className="flex items-center gap-3 rounded-xl bg-muted/50 p-3 text-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {logo ? <img src={logo} alt="Your logo" className="h-12 w-12 rounded-lg object-contain" /> : <ImageUp className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <span className="min-w-0 flex-1">{logo ? "Logo added." : "Add your logo now, or later in Manage."}</span>
              <Button type="button" variant="outline" className="h-11" onClick={() => file.current?.click()} data-testid="sb-logo">{logo ? "Change" : "Add logo"}</Button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <p className="text-sm text-muted-foreground">You become the owner. Add your people by email once the business is made.</p>
            <Field id="leave-country" label="Country for national holidays"><Select id="leave-country" value={country} onChange={(e) => setCountry(e.target.value)} className="h-12">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
            <Checkbox checked={onSchedule} onChange={(e) => setOnSchedule(e.target.checked)} data-testid="leave-me-on">Include me on the schedule</Checkbox>
          </>
        )}

        {step === 3 && (
          <dl className="divide-y rounded-xl border text-sm" data-testid="leave-review">
            {([["Business", name.replace(/\s+/g, " ").trim()], ["Does", trade === LEAVE_ONLY ? "Only leave and schedule" : tmpl?.trade.label ?? ""], ["Phone", d.phone], ["Email", d.email], ["Address", d.address], ["Currency", d.currency], ["Logo", logo ? "Added" : "Add later in Manage"], ["Holidays", COUNTRIES.find((c) => c.code === country)?.name ?? country]] as const).filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="flex gap-3 px-3 py-2"><dt className="w-20 shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 flex-1 break-words font-medium">{v}</dd></div>
            ))}
          </dl>
        )}

        <div className="flex gap-2 pt-1">
          {step > 0 ? <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => { setError(null); setStep(step - 1); }} data-testid="sb-back">Back</Button> : <Button type="button" variant="outline" className="h-11 flex-1" onClick={onClose}>Cancel</Button>}
          {step < STEPS.length - 1
            ? <Button type="button" className="h-11 flex-1" onClick={next} data-testid="sb-next">Next</Button>
            : <Button type="button" className="h-11 flex-1" disabled={busy} onClick={() => void create()} data-testid="leave-create-btn">{busy ? "Creating…" : "Create business"}</Button>}
        </div>
      </div>
    </BottomSheet>
  );
}
