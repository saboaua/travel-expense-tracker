"use client";

import { useEffect, useState } from "react";
import { ProSubHeader } from "@/components/admin/ProSubHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import { DEFAULT_PLAN_RULES, type PlanRules } from "@/lib/limits";

const MODES = [
  { id: "plan_ends", short: "Until Pro ends", hint: "Each person keeps the business features for as long as their Pro runs, then needs Business" },
  { id: "fixed_date", short: "Fixed date", hint: "Everyone who has Pro on the first day keeps them until the same last day" },
] as const;

export default function GrandfatherPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(true);
  const [keeping, setKeeping] = useState(0);
  const [today, setToday] = useState("");
  const [r, setR] = useState<PlanRules>(DEFAULT_PLAN_RULES);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/plan-rules");
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.error) setError(json.error || "Could not load.");
      else { setR(json.rules); setReady(!!json.ready); setKeeping(json.keeping ?? 0); setToday(json.today); }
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
          <Card><CardContent className="space-y-1.5 py-4">
            <label htmlFor="split-from" className="text-sm font-semibold">First day of the split</label>
            <Input id="split-from" type="date" min={today} value={r.split_from ?? ""} onChange={(e) => setR((x) => ({ ...x, split_from: e.target.value || null }))} data-testid="split-from" />
            <p className="text-xs leading-relaxed text-muted-foreground">From this day, trip and project reports, accounting export, more than two projects and the other business features need the Business plan. Leave it empty to keep everything as it is.</p>
          </CardContent></Card>
          <Card><CardContent className="space-y-2 py-4">
            <p className="text-sm font-semibold" id="gf-label">People who have Pro on that day</p>
            <Tabs label="How long they keep them" semantics="group" fullWidth value={r.grandfather} onChange={(v) => setR((x) => ({ ...x, grandfather: v as PlanRules["grandfather"] }))} options={MODES.map((m) => ({ id: m.id, label: m.short }))} testIdPrefix="gf" />
            <p className="text-xs leading-relaxed text-muted-foreground" data-testid="gf-hint">{MODES.find((m) => m.id === r.grandfather)?.hint}</p>
            {r.grandfather === "fixed_date" && (
              <div className="space-y-1.5 pt-2"><label htmlFor="gf-until" className="text-sm font-semibold">Last day they keep them</label><Input id="gf-until" type="date" value={r.grandfather_until ?? ""} onChange={(e) => setR((x) => ({ ...x, grandfather_until: e.target.value || null }))} data-testid="gf-until" /></div>
            )}
          </CardContent></Card>
          <Button onClick={() => send(r.split_from)} disabled={saving} className="min-h-12 w-full" data-testid="split-save">{saving ? "Saving…" : "Save"}</Button>
          {r.split_from && <Button variant="outline" onClick={() => send(null)} disabled={saving} className="min-h-12 w-full" data-testid="split-clear">Clear the split</Button>}
          <p className="text-xs leading-relaxed text-muted-foreground">The list of who keeps the features is taken when you save, from the people who have Pro that day. Anyone who gets Pro later starts on the new rules. Business owners and admins are never affected.</p>
        </>
      )}
    </div>
  );
}
