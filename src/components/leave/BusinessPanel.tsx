"use client";

import { useState } from "react";
import { Building2, FileText, Phone, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { DetailsFields, emailProblem, type Details } from "@/components/jobs/DetailsFields";
import { TradePicker } from "@/components/jobs/TradePicker";
import { Field, Msg, Panel } from "@/components/leave/parts";
import { LogoPanel } from "@/components/leave/LogoPanel";
import { createClient } from "@/lib/supabase/client";
import { jobsMessage } from "@/lib/jobs/jobs";
import { LEAVE_ONLY, seedFields, templateOf, type SeedDb } from "@/lib/jobs/templates";
import { tradeOf } from "@/lib/jobs/trades";
import { leaveCode, leaveMessage } from "@/lib/leave/errors";
import type { OrgState } from "@/lib/leave/use-leave";

/** Everything about the business itself, in one place: name, logo, how to reach it, and the kind of work (which turns Jobs on). Only the owner opens it. */
export function BusinessPanel({ s }: { s: OrgState }) {
  const org = s.org!;
  const trade = tradeOf(org.trade);
  const [name, setName] = useState(org.name);
  const [d, setD] = useState<Details>({ phone: org.contact_phone ?? "", email: org.contact_email ?? "", address: org.contact_address ?? "", pay: org.pay_instructions ?? "", currency: org.currency ?? "AWG" });
  const [autoEmail, setAutoEmail] = useState(!!org.report_auto_email);
  const [reportNote, setReportNote] = useState(org.report_note ?? "");
  const [changing, setChanging] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return setError("Enter a name for the business.");
    const bad = emailProblem(d.email);
    if (bad) return setError(bad);
    setBusy(true); setError(null); setNote(null);
    const db = createClient();
    const a = await db.from("leave_orgs").update({ name: n.slice(0, 80) }).eq("id", org.id);
    if (a.error) { setBusy(false); return setError(leaveMessage(leaveCode(a.error.message))); }
    const b = await db.rpc("jobs_set_profile", { p_org: org.id, p_phone: d.phone, p_email: d.email, p_address: d.address, p_pay: d.pay, p_currency: d.currency });
    setBusy(false);
    if (b.error) return setError(jobsMessage(b.error.message));
    setNote("Saved.");
    await s.reload();
  }

  async function saveReport() {
    setBusy(true); setError(null); setNote(null);
    const r = await createClient().rpc("jobs_report_settings", { p_org: org.id, p_auto_email: autoEmail, p_note: reportNote });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    setNote("Report settings saved.");
    await s.reload();
  }

  async function confirmTrade() {
    if (!picked) return;
    setBusy(true); setError(null); setNote(null);
    const db = createClient();
    const next = picked === LEAVE_ONLY ? null : picked;
    const r = await db.rpc("jobs_set_trade", { p_org: org.id, p_trade: next });
    if (r.error) { setBusy(false); return setError(jobsMessage(r.error.message)); }
    const added = next && !org.trade ? await seedFields(db as unknown as SeedDb, org.id, next) : 0;
    setBusy(false);
    setChanging(false); setPicked(null);
    setNote(next ? `${tradeOf(next)?.label} is on. ${org.trade ? "Jobs you already made keep their types." : `Jobs now shows in your menu${added ? `, with a finish form of ${added} questions to change as you like` : ""}.`}` : "Jobs is off. Your clients, jobs and invoices are kept if you turn it back on.");
    await s.reload();
  }

  return (
    <div className="space-y-3" data-testid="leave-business">
      <Msg error={error} note={note} testId="business" />
      <LogoPanel s={s} />
      <form onSubmit={save} className="space-y-3" data-testid="business-form">
        <Panel icon={Building2} title="Business" hint="The name your people and clients see">
          <Field id="ls-name" label="Name"><Input id="ls-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-12" data-testid="ls-name" /></Field>
        </Panel>
        <Panel icon={Phone} title="Contact and payment" hint="Printed on invoices, receipts and your booking page">
          <DetailsFields id="bd" v={d} set={(p) => setD((c) => ({ ...c, ...p }))} />
        </Panel>
        <div className="flex justify-end"><Button type="submit" className="h-12 w-full sm:w-auto sm:px-8" disabled={busy} data-testid="business-save">Save business</Button></div>
      </form>
      {trade && (
        <Panel icon={FileText} title="Service report" hint="What the client gets when a job is finished: a page with your logo, what was done and the photos. Business Pro." testId="business-report">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 p-3">
            <span className="min-w-0 text-sm"><b className="block">Email it as soon as a job is finished</b><span className="block text-xs text-muted-foreground">Only when the client has an email address. You can always send it yourself by email, WhatsApp or Telegram.</span></span>
            <Switch checked={autoEmail} onChange={setAutoEmail} label="Email the report as soon as a job is finished" testId="report-auto" />
          </div>
          <Field id="rp-note" label="A line at the end of every report"><Input id="rp-note" value={reportNote} maxLength={300} onChange={(e) => setReportNote(e.target.value)} className="h-12" placeholder="Thank you! Questions? Reply to this message." data-testid="report-note" /></Field>
          <div className="flex justify-end"><Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => void saveReport()} data-testid="report-save">Save</Button></div>
        </Panel>
      )}
      <Panel icon={Wrench} title="Kind of work" hint={trade ? "Jobs is on for this business" : "Jobs is off. Add it to book jobs, clients and invoices."} testId="business-trade">
        {!changing ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="min-w-0 flex-1 text-sm"><b>{trade ? trade.label : "Only leave and schedule"}</b>{trade && <span className="block text-muted-foreground">{templateOf(trade.id)?.lines[0]}</span>}</span>
            <Button type="button" variant="outline" className="h-11" onClick={() => { setChanging(true); setPicked(null); }} data-testid="business-trade-change">{trade ? "Change" : "Add jobs"}</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <TradePicker value={picked ?? org.trade ?? LEAVE_ONLY} current={org.trade ?? LEAVE_ONLY} onChange={setPicked} disabled={busy} />
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => { setChanging(false); setPicked(null); }} data-testid="trade-cancel">Cancel</Button>
              <Button type="button" className="h-11 flex-1" disabled={busy || !picked || picked === (org.trade ?? LEAVE_ONLY)} onClick={() => void confirmTrade()} data-testid="trade-confirm">Confirm</Button>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
