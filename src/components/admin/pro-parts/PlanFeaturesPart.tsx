"use client";

import { useEffect, useState } from "react";
import { ProSubHeader } from "@/components/admin/ProSubHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SetupCard } from "@/components/ui/setup-card";
import { Tabs } from "@/components/ui/tabs";
import { Briefcase, CircleHelp, Crown, User, type LucideIcon } from "lucide-react";
import { SWITCHABLE } from "@/lib/limits";
import { TIERS, TIER_LABEL, withOverrides, type Tier } from "@/lib/plan-tiers";

const TIER_ICON: Record<Tier, LucideIcon> = { free: User, pro: Crown, business: Briefcase };
const GROUPS = [{ id: "personal", title: "Personal" }, { id: "business", title: "Business" }] as const;

export function PlanFeaturesPart() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(true);
  const [tiers, setTiers] = useState<Record<string, Tier>>({});

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/plan-rules");
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.error) setError(json.error || "Could not load.");
      else { setTiers(json.rules.tiers ?? {}); setReady(!!json.ready); }
      setLoading(false);
    })();
  }, []);

  const features = withOverrides(tiers);
  const save = async () => {
    setSaving(true); setError(null); setNotice(null);
    const res = await fetch("/api/admin/plan-rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tiers }) });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(json.error || "Could not save.");
    setNotice("Saved. The Plans page and the locks follow these switches.");
  };

  return (
    <div className="space-y-5 p-4 md:p-8">
      <ProSubHeader active="plan_features" title="Plan features" description="Choose the first plan that includes each feature" />
      {error && <Alert>{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}
      {!ready && !loading && <Alert>Plans are not set up in the database yet. Run supabase/migration_plans_1.sql first, then save.</Alert>}
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : (
        <>
          <SetupCard icon={CircleHelp} title="How to set this up" help="Each switch is the first plan that gets a feature" bodyClassName="space-y-2 text-sm leading-relaxed" data-testid="features-help">
            <p>Each switch says <b>the first plan that gets the feature</b>. It is not a choice between three separate plans.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li><b>Free</b>: everyone gets it, including people with no plan.</li>
              <li><b>Pro</b>: Pro and Business people get it. Free people see a lock.</li>
              <li><b>Business</b>: only Business people get it. Pro and Free see a lock.</li>
            </ul>
            <p>Free always works. Nothing here can turn Free off, because the basics (budget, trips, AI scans, documents) are fixed on Free and are not listed as switches. Moving a feature up only locks that one feature for people on the lower plans.</p>
            <p>Business owners always get everything in Pro. The number of scans, documents and so on that Free gets is under Edit limits on the Free plan.</p>
            <p>Business features only move from Pro to Business on the day you choose with Set the day at the top of the Plans tab. Until then Pro keeps them.</p>
          </SetupCard>
          {GROUPS.map((g) => (
            <SetupCard key={g.id} icon={g.id === "business" ? Briefcase : User} title={g.title} help={g.id === "business" ? "Features for running a business" : "Features for personal use"} bodyClassName="space-y-1">
              <ul className="divide-y">
                {features.filter((f) => f.group === g.id).map((f) => (
                  <li key={f.id} className="space-y-2 py-3" data-testid={`feature-${f.id}`}>
                    <p className="text-[15px] font-bold">{f.label}</p>
                    {!SWITCHABLE.has(f.id) ? <p className="text-xs text-muted-foreground" data-testid={`fixed-${f.id}`}>{f.tier === "free" ? "Free for everyone. Fixed." : `${TIER_LABEL[f.tier]} and up. Fixed here: it follows its own limits and plans.`}</p> : <>
                    <Tabs label={`Plan for ${f.label}`} semantics="group" fullWidth value={f.tier} onChange={(v) => setTiers((t) => ({ ...t, [f.id]: v as Tier }))} options={TIERS.map((t) => ({ id: t, label: TIER_LABEL[t], icon: TIER_ICON[t] }))} testIdPrefix={`tier-${f.id}`} />
                    <p className="text-xs text-muted-foreground" data-testid={`result-${f.id}`}>{f.tier === "free" ? "Everyone gets it." : f.tier === "pro" ? "Pro and Business get it. Free is locked." : "Only Business gets it. Free and Pro are locked."}</p></>}
                  </li>
                ))}
              </ul>
            </SetupCard>
          ))}
          <Button onClick={save} disabled={saving} className="min-h-12 w-full" data-testid="features-save">{saving ? "Saving…" : "Save"}</Button>
          <p className="text-xs leading-relaxed text-muted-foreground">Until you set a first day under Current Pro people, nothing changes for anyone: Pro keeps the business features it has today.</p>
        </>
      )}
    </div>
  );
}
