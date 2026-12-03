"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

type Provider = { name: string; reset: string; web: string };
const URL_RE = /^https?:\/\/\S+$/i;
const link = "flex min-h-12 items-center justify-between gap-2 rounded-xl border px-4 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** The company you buy IPTV subscriptions from: its name and two links you open all the time. */
export function ProviderCard({ canEdit }: { canEdit: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [p, setP] = useState<Provider | null>(null);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Provider>({ name: "", reset: "", web: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from("app_settings").select("iptv_provider_name, iptv_provider_reset_url, iptv_provider_web_url").eq("id", 1).single();
    // before the database update is run the columns do not exist: the card stays hidden for people who cannot set it up
    if (e || !data) return setP({ name: "", reset: "", web: "" });
    const d = data as Record<string, string | null>;
    setP({ name: d.iptv_provider_name ?? "", reset: d.iptv_provider_reset_url ?? "", web: d.iptv_provider_web_url ?? "" });
  }, [supabase]);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setError("");
    const name = draft.name.trim(), reset = draft.reset.trim(), web = draft.web.trim();
    if (reset && !URL_RE.test(reset)) return setError("The reset and donation checker link must start with https://");
    if (web && !URL_RE.test(web)) return setError("The web page link must start with https://");
    setSaving(true);
    const { error: e } = await supabase.from("app_settings").update({ iptv_provider_name: name || null, iptv_provider_reset_url: reset || null, iptv_provider_web_url: web || null }).eq("id", 1);
    setSaving(false);
    if (e) return setError(/column|schema cache/i.test(e.message) ? "Run supabase/migration_iptv_payments.sql in the Supabase SQL Editor first." : "Could not save. Try again.");
    setEdit(false);
    await load();
  };

  if (!p) return null;
  const empty = !p.name && !p.reset && !p.web;
  if (empty && !canEdit) return null;
  return (
    <Card className="space-y-3 p-4" data-testid="iptv-provider">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0"><h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">My IPTV provider</h2>{!edit && <p className="truncate text-lg font-bold" data-testid="iptv-provider-name">{p.name || "Not set yet"}</p>}</div>
        {canEdit && !edit && <button type="button" onClick={() => { setDraft(p); setEdit(true); }} className="min-h-11 px-2 text-sm font-semibold text-primary" data-testid="iptv-provider-edit">{empty ? "Add" : "Edit"}</button>}
      </div>
      {edit ? (
        <div className="space-y-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">Provider name<Input value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} data-testid="iptv-provider-name-input" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">IPTV Reset &amp; Donation Checker link<Input value={draft.reset} maxLength={300} inputMode="url" placeholder="https://" onChange={(e) => setDraft({ ...draft, reset: e.target.value })} data-testid="iptv-provider-reset-input" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">IPTV Web Page link<Input value={draft.web} maxLength={300} inputMode="url" placeholder="https://" onChange={(e) => setDraft({ ...draft, web: e.target.value })} data-testid="iptv-provider-web-input" /></label>
          {error && <p role="alert" className="text-sm font-medium text-destructive" data-testid="iptv-provider-error">{error}</p>}
          <div className="flex gap-2"><Button className="h-11 flex-1" disabled={saving} onClick={() => void save()} data-testid="iptv-provider-save">{saving ? "Saving…" : "Save"}</Button><Button variant="outline" className="h-11" onClick={() => { setEdit(false); setError(""); }}>Cancel</Button></div>
        </div>
      ) : (
        <div className="space-y-2">
          {p.reset && <a href={p.reset} target="_blank" rel="noopener noreferrer" className={link} data-testid="iptv-provider-reset">IPTV Reset &amp; Donation Checker<ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" /></a>}
          {p.web && <a href={p.web} target="_blank" rel="noopener noreferrer" className={link} data-testid="iptv-provider-web">IPTV Web Page<ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" /></a>}
        </div>
      )}
    </Card>
  );
}
