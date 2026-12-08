"use client";

import { useEffect, useState } from "react";
import { ProSubHeader } from "@/components/admin/ProSubHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import { Briefcase, CalendarDays, Crown, Users } from "lucide-react";
import { DEFAULT_PLAN_RULES, type PlanRules } from "@/lib/limits";

const MODES = [
  { id: "plan_ends", short: "Until Pro ends", hint: "Each person keeps the business features for as long as their Pro runs, then needs Business" },
  { id: "fixed_date", short: "Fixed date", hint: "Everyone who has Pro on the first day keeps them until the same last day" },
] as const;

type ProPerson = { name: string; email: string | null; period: string; ends_on: string | null; saved: boolean; until: string | null };
type BizPerson = { name: string; email: string | null; plan_name: string; ends_on: string | null };

export function GrandfatherPart() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(true);
  const [keeping, setKeeping] = useState(0);
  const [today, setToday] = useState("");
  const [r, setR] = useState<PlanRules>(DEFAULT_PLAN_RULES);
  const [pro, setPro] = useState<ProPerson[]>([]);
  const [biz, setBiz] = useState<BizPerson[]>([]);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/plan-rules");
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.error) setError(json.error || "Could not load.");
      else { setR(json.rules); setReady(!!json.ready); setKeeping(json.keeping ?? 0); setToday(json.today); setPro(json.pro ?? []); setBiz(json.business ?? []); }
      setLoading(false);
    })();
  }, []);

  const send = async (split_from: string | null) => {
    setSaving(true); setError(null); setNotice(null);
    const res = await fetch("/api/admin/plan-rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ split_from, grandfather: r.grandfather, grandfather_until: r.grandfather_until }) });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(json.error || "Could not save.");
    setKeeping(json.keeping ?? 0);
    setR((x) => ({ ...x, split_from }));
    const again = await fetch("/api/admin/plan-rules").then((x) => x.json()).catch(() => ({}));
    if (again.pro) setPro(again.pro);
    setNotice(split_from ? `Saved. ${json.keeping ?? 0} current Pro ${json.keeping === 1 ? "person keeps" : "people keep"} the business features.` : "Cleared. Pro has the business features again, for everyone.");
  };

  const state = !r.split_from ? "Not started: Pro has the business features, nothing changes."
    : r.split_from > today ? `Starts on ${r.split_from}. Until then nothing changes.`
    : `Started on ${r.split_from}. Business features need the Business plan, except for ${keeping} current Pro ${keeping === 1 ? "person" : "people"}.`;

  return (
    <div className="space-y-5 p-4 md:p-8">
      <ProSubHeader active="grandfather" title="Current Pro people" description="When business features move to Business, and who keeps them" />
      {error && <Alert>{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}
      {!ready && !loading && <Alert>Plans are not set up in the database yet. Run supabase/migration_plans_1.sql first.</Alert>}
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : (
        <>
          <p className="rounded-xl bg-muted px-4 py-3 text-sm font-semibold" data-testid="split-summary">{state}</p>
          <SetupCard icon={CalendarDays} title="First day of the split" help="When business features move to Business" bodyClassName="space-y-1.5">
            <label htmlFor="split-from" className="text-sm font-semibold">First day of the split</label>
            <Input id="split-from" type="date" min={today} value={r.split_from ?? ""} onChange={(e) => setR((x) => ({ ...x, split_from: e.target.value || null }))} data-testid="split-from" />
            <p className="text-xs leading-relaxed text-muted-foreground">From this day, trip and project reports, accounting export, more than two projects and the other business features need the Business plan. Leave it empty to keep everything as it is.</p>
          </SetupCard>
          <SetupCard icon={Users} title="People who have Pro on that day" help="How long they keep the business features" bodyClassName="space-y-2">
            <Tabs label="How long they keep them" semantics="group" fullWidth value={r.grandfather} onChange={(v) => setR((x) => ({ ...x, grandfather: v as PlanRules["grandfather"] }))} options={MODES.map((m) => ({ id: m.id, label: m.short }))} testIdPrefix="gf" />
            <p className="text-xs leading-relaxed text-muted-foreground" data-testid="gf-hint">{MODES.find((m) => m.id === r.grandfather)?.hint}</p>
            {r.grandfather === "fixed_date" && (
              <div className="space-y-1.5 pt-2"><label htmlFor="gf-until" className="text-sm font-semibold">Last day they keep them</label><Input id="gf-until" type="date" value={r.grandfather_until ?? ""} onChange={(e) => setR((x) => ({ ...x, grandfather_until: e.target.value || null }))} data-testid="gf-until" /></div>
            )}
          </SetupCard>
          <Button onClick={() => send(r.split_from)} disabled={saving} className="min-h-12 w-full" data-testid="split-save">{saving ? "Saving…" : "Save"}</Button>
          {r.split_from && <Button variant="outline" onClick={() => send(null)} disabled={saving} className="min-h-12 w-full" data-testid="split-clear">Clear the split</Button>}
          <SetupCard icon={Crown} title="Pro people now" help="Who has Pro today" end={<HeaderChip>{pro.length}</HeaderChip>} bodyClassName="space-y-1" data-testid="gf-pro-list">
            {pro.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has Pro right now.</p> : (
              <ul className="divide-y">
                {pro.map((p) => {
                  const started = !!r.split_from && r.split_from <= today;
                  const until = p.saved ? p.until : r.grandfather === "fixed_date" ? r.grandfather_until : p.ends_on;
                  const line = !r.split_from ? "Has the business features. Nothing changes yet." : p.saved ? `Keeps the business features ${until ? "until " + until : "while Pro runs"}` : `Would keep them ${until ? "until " + until : "while Pro runs"}. Save to lock this in.`;
                  return (
                    <li key={(p.email ?? p.name) + p.period} className="flex items-center gap-3 py-2.5">
                      <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold">{p.name}</span><span className="block truncate text-xs text-muted-foreground">{p.email}</span></span>
                      <span className="max-w-[55%] text-right text-xs text-muted-foreground"><span className="block font-bold text-foreground">{p.period === "trial" ? "Free month" : p.period === "gift" ? "Gift" : p.period === "yearly" ? "Yearly" : "Monthly"}{p.ends_on ? `, until ${p.ends_on}` : ", no end date"}</span>{started || r.split_from ? line : "Business features included"}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </SetupCard>
          <SetupCard icon={Briefcase} title="Business people" help="Who has a Business plan" end={<HeaderChip>{biz.length}</HeaderChip>} bodyClassName="space-y-1" data-testid="gf-business-list">
            {biz.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has a Business plan yet. Give one under People and access.</p> : (
              <ul className="divide-y">
                {biz.map((b) => (
                  <li key={(b.email ?? b.name) + b.plan_name} className="flex items-center gap-3 py-2.5">
                    <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold">{b.name}</span><span className="block truncate text-xs text-muted-foreground">{b.email}</span></span>
                    <span className="text-right text-xs text-muted-foreground"><span className="block font-bold text-foreground">{b.plan_name}</span>{b.ends_on ? `Until ${b.ends_on}` : "No end date"}</span>
                  </li>
                ))}
              </ul>
            )}
          </SetupCard>
          <p className="text-xs leading-relaxed text-muted-foreground">The list of who keeps the features is taken when you save, from the people who have Pro that day. Anyone who gets Pro later starts on the new rules. Business owners and admins are never affected.</p>
        </>
      )}
    </div>
  );
}
