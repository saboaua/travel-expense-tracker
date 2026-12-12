"use client";

import { useEffect, useState } from "react";
import { Copy, Lock, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { ToggleChip } from "@/components/ui/chip";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Field, Msg } from "@/components/leave/parts";
import { createClient } from "@/lib/supabase/client";
import { BOOKING_COLS, SLOT_LENGTHS, WEEKDAYS, bookingUrl, settingsFrom, shareMessage, slotsPerDay, slugify, validateSettings, type BookingSettings } from "@/lib/jobs/booking";
import { durationText, jobsMessage, whatsappLink } from "@/lib/jobs/jobs";
import { tradeOf } from "@/lib/jobs/trades";

const Section = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <section className="space-y-3 rounded-2xl border bg-card p-4"><div><h3 className="text-[15px] font-bold">{title}</h3>{hint && <p className="text-[13px] text-muted-foreground">{hint}</p>}</div>{children}</section>
);

/** The owner's settings for the client booking link: on or off, the link name, the days and hours, how long a visit is, and which types clients can ask for. Business Pro. */
export function BookingSheet({ orgId, orgName, trade, pro, onClose, onSaved }: { orgId: string; orgName: string; trade: string | null; pro: boolean; onClose: () => void; onSaved: (note: string) => void }) {
  const types = tradeOf(trade)?.types ?? [];
  const [v, setV] = useState<BookingSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void createClient().from("job_booking").select(BOOKING_COLS).eq("org_id", orgId).maybeSingle().then((r) => {
      if (!live) return;
      const s = settingsFrom(r.data as Record<string, unknown> | null);
      setV(s.slug ? s : { ...s, slug: slugify(orgName) });
    });
    return () => { live = false; };
  }, [orgId, orgName]);

  if (!v) return <BottomSheet title="Booking link" onClose={onClose} testId="booking-sheet"><div className="h-40 animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading" /></BottomSheet>;
  const set = (p: Partial<BookingSettings>) => setV({ ...v, ...p });
  const link = v.slug ? bookingUrl(window.location.origin, v.slug) : "";
  const offered = v.kinds.length === 0 ? types.map((t) => t.id) : v.kinds;
  const toggleKind = (id: string) => {
    const next = offered.includes(id) ? offered.filter((k) => k !== id) : [...offered, id];
    if (next.length === 0) return;
    set({ kinds: next.length === types.length ? [] : next });
  };
  const toggleDay = (n: number) => { const next = v.work_days.includes(n) ? v.work_days.filter((d) => d !== n) : [...v.work_days, n].sort(); if (next.length) set({ work_days: next }); };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!v) return;
    const bad = validateSettings(v);
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const r = await createClient().rpc("booking_save", { p_org: orgId, p_enabled: v.enabled, p_slug: v.slug, p_work_days: v.work_days, p_open: v.open_time, p_close: v.close_time, p_slot: v.slot_minutes, p_capacity: v.capacity, p_notice: v.min_notice_days, p_horizon: v.horizon_days, p_kinds: v.kinds, p_intro: v.intro });
    setBusy(false);
    if (r.error) return setError(jobsMessage(r.error.message));
    onSaved(v.enabled ? "Booking link is on." : "Booking link saved. It is off.");
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); setNote("Link copied. Paste it in a message."); setError(null); } catch { setError("Could not copy. Select the link and copy it."); }
  }

  return (
    <BottomSheet title="Booking link" onClose={onClose} testId="booking-sheet" tall wide>
      <form onSubmit={save} className="space-y-4" data-testid="booking-form">
        <Msg error={error} note={note} testId="booking" />
        {!pro && <p className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-[13px]" data-testid="booking-pro"><Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />The booking link is part of Business Pro. You can prepare it now and switch it on after you upgrade.</p>}
        <div className="grid gap-4 md:grid-cols-2 md:items-start">
          <div className="space-y-4">
            <Section title="Your link" hint="Send this to clients. They pick a day and time, and you confirm each one.">
              <div className="flex items-center justify-between gap-3"><b className="text-sm">Take bookings online</b><Switch checked={v.enabled} onChange={(on) => set({ enabled: on })} label="Take bookings online" disabled={!pro && !v.enabled} testId="booking-on" /></div>
              <Field id="bk-slug" label="Link name">
                <Input id="bk-slug" value={v.slug} maxLength={40} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} className="h-12" placeholder="cool-breeze-ac" data-testid="booking-slug" />
              </Field>
              {link && (
                <div className="space-y-2 rounded-xl bg-muted/50 p-3" data-testid="booking-link">
                  <p className="break-all text-[13px]">{link}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => void copy()} data-testid="booking-copy"><Copy className="h-4 w-4" aria-hidden="true" />Copy link</Button>
                    <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => window.open(whatsappLink("", shareMessage(orgName, link)), "_blank", "noopener")} data-testid="booking-share"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</Button>
                  </div>
                </div>
              )}
              <Field id="bk-intro" label="Welcome note (optional)"><Textarea id="bk-intro" value={v.intro} maxLength={300} onChange={(e) => set({ intro: e.target.value })} className="min-h-20" placeholder="We cover the whole island. Call us for urgent repairs." data-testid="booking-intro" /></Field>
            </Section>
            {types.length > 1 && (
              <Section title="What clients can ask for" hint="Turn off a type to hide it from the page.">
                <div className="flex flex-wrap gap-2">{types.map((t) => <ToggleChip key={t.id} on={offered.includes(t.id)} onClick={() => toggleKind(t.id)}>{t.label}</ToggleChip>)}</div>
              </Section>
            )}
          </div>
          <Section title="When you take jobs" hint={`${slotsPerDay(v)} start times a day, from ${v.open_time} to ${v.close_time}.`}>
            <fieldset className="space-y-2"><legend className="mb-1 text-xs text-muted-foreground">Days</legend>
              <div className="flex flex-wrap gap-2">{WEEKDAYS.map((d) => <ToggleChip key={d.n} on={v.work_days.includes(d.n)} onClick={() => toggleDay(d.n)} aria-label={d.long}>{d.short}</ToggleChip>)}</div>
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <Field id="bk-open" label="Opens" className="min-w-0"><Input id="bk-open" type="time" value={v.open_time} onChange={(e) => set({ open_time: e.target.value })} className="h-12 w-full min-w-0 max-w-full" data-testid="booking-open" /></Field>
              <Field id="bk-close" label="Closes" className="min-w-0"><Input id="bk-close" type="time" value={v.close_time} onChange={(e) => set({ close_time: e.target.value })} className="h-12 w-full min-w-0 max-w-full" data-testid="booking-close" /></Field>
            </div>
            <Field id="bk-slot" label="Visit length">
              <Select id="bk-slot" value={v.slot_minutes} onChange={(e) => set({ slot_minutes: Number(e.target.value) })} className="h-12" data-testid="booking-slot">{SLOT_LENGTHS.map((m) => <option key={m} value={m}>{durationText(m)}</option>)}</Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field id="bk-cap" label="Visits at the same time" className="min-w-0"><Select id="bk-cap" value={v.capacity} onChange={(e) => set({ capacity: Number(e.target.value) })} className="h-12" data-testid="booking-capacity">{[1, 2, 3, 4, 5, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
              <Field id="bk-notice" label="Earliest booking" className="min-w-0"><Select id="bk-notice" value={v.min_notice_days} onChange={(e) => set({ min_notice_days: Number(e.target.value) })} className="h-12" data-testid="booking-notice">{[[0, "Today"], [1, "Tomorrow"], [2, "In 2 days"], [3, "In 3 days"], [7, "In a week"]].map(([n, t]) => <option key={n} value={n}>{t}</option>)}</Select></Field>
            </div>
          </Section>
        </div>
        <div className="flex justify-end gap-2 border-t pt-4">
          <Button type="button" variant="outline" className="h-11 min-w-28" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" className="h-11 min-w-36" disabled={busy} data-testid="booking-save">Save</Button>
        </div>
      </form>
    </BottomSheet>
  );
}
