"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ProSubHeader } from "@/components/admin/ProSubHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { TIERS, TIER_LABEL, withOverrides, type Tier } from "@/lib/plan-tiers";

const GROUPS = [{ id: "personal", title: "Personal" }, { id: "business", title: "Business" }] as const;

export default function PlanFeaturesPage() {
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
          <p className="text-xs leading-relaxed text-muted-foreground">A higher plan always includes what the lower plans have. Business includes Pro for its owner. The limits on Free, such as the number of scans, are under <Link href="/admin/pro/limits" className="font-bold underline">Free plan limits</Link>. Some features are gated by the limits page start days as well, and those keep working as before.</p>
          {GROUPS.map((g) => (
            <Card key={g.id}><CardContent className="space-y-1 py-4">
              <h2 className="text-sm font-extrabold">{g.title}</h2>
              <ul className="divide-y">
                {features.filter((f) => f.group === g.id).map((f) => (
                  <li key={f.id} className="space-y-2 py-3" data-testid={`feature-${f.id}`}>
                    <p className="text-[15px] font-bold">{f.label}</p>
                    <Tabs label={`Plan for ${f.label}`} semantics="group" fullWidth value={f.tier} onChange={(v) => setTiers((t) => ({ ...t, [f.id]: v as Tier }))} options={TIERS.map((t) => ({ id: t, label: TIER_LABEL[t] }))} testIdPrefix={`tier-${f.id}`} />
                  </li>
                ))}
              </ul>
            </CardContent></Card>
          ))}
          <Button onClick={save} disabled={saving} className="min-h-12 w-full" data-testid="features-save">{saving ? "Saving…" : "Save"}</Button>
          <p className="text-xs leading-relaxed text-muted-foreground">Until you set a first day under Current Pro people, nothing changes for anyone: Pro keeps the business features it has today.</p>
        </>
      )}
    </div>
  );
}
