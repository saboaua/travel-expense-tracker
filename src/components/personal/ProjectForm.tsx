"use client";

import { Select } from "@/components/ui/select";
import { Alert } from "@/components/ui/alert";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { SetupCard } from "@/components/ui/setup-card";
import { TileButton } from "@/components/ui/TileButton";
import { Hammer, Plane } from "lucide-react";
import { KIND_META, type PersonalKind } from "@/lib/personal/constants";
import { useCurrencies } from "@/lib/use-currencies";
import { fetchProjectBundle, projectKey, type ProjectBundle } from "@/lib/offline-personal";
import { browserKv, loadWithCache } from "@/lib/offline-store";
import { browserOutbox } from "@/lib/outbox";
import { isRowSave, makeRowApi, saveRow } from "@/lib/row-outbox";
import { OfflineNotice } from "@/components/OfflineNotice";
import { TypePicker } from "@/components/personal/ProjectType";
import { customTypesFrom, resolveType, typeColumns, typeId, type ProjectTypeInfo } from "@/lib/personal/project-types";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { usePro } from "@/lib/use-pro";
import { tripsStatus } from "@/lib/personal/trip-limit";


export function ProjectForm({ kind, projectId }: { kind: PersonalKind; projectId?: string }) {
  const meta = KIND_META[kind];
  const router = useRouter();
  const currencies = useCurrencies();
  const [name, setName] = useState("");
  const [destination, setDestination] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [budget, setBudget] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [status, setStatus] = useState<"active" | "completed">("active");
  const [ptype, setPtype] = useState<ProjectTypeInfo>(resolveType(null));
  const [startType, setStartType] = useState<string>(typeId(null));
  const [customs, setCustoms] = useState<ProjectTypeInfo[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const pro = usePro();
  const [activeTrips, setActiveTrips] = useState<number | null>(null);
  // Free keeps one trip going at a time. Offline or before the count loads, nothing is blocked.
  useEffect(() => {
    if (kind !== "personal_trip" || projectId) return;
    createClient().from("personal_projects").select("id", { count: "exact", head: true }).eq("kind", "personal_trip").eq("status", "active").then(({ count, error: e }) => { if (!e && count != null) setActiveTrips(count); }, () => {});
  }, [kind, projectId]);
  const tripCap = kind === "personal_trip" && !projectId && pro === false && activeTrips != null ? tripsStatus(false, activeTrips) : null;

  // Types this person made before, so a second project can pick them again (none when offline or before the migration)
  useEffect(() => {
    if (kind !== "home_project") return;
    createClient().from("personal_projects").select("project_type, type_label, type_icon, type_color").eq("kind", "home_project").then(({ data }) => setCustoms(customTypesFrom((data as never[]) ?? [])), () => {});
  }, [kind]);

  useEffect(() => {
    if (!projectId) return;
    (async () => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession(); // read from the phone, so it works offline
      const uid = session?.user.id;
      if (!uid) return setError("Sign in again to open this.");
      const res = await loadWithCache<ProjectBundle>(browserKv, projectKey(uid, projectId), () => fetchProjectBundle(supabase, projectId));
      const waiting = (await browserOutbox.list().catch(() => [])).find((i) => i.id === projectId && i.userId === uid);
      const waitingRow = waiting && isRowSave(waiting) && waiting.table === "personal_projects" ? waiting.row : null;
      if (!res.ok && !waitingRow) return setError("Could not open this. Open it once while online.");
      setSavedAt(res.ok && res.fromCache ? res.savedAt : null);
      const data = { ...(res.ok ? res.data.project : {}), ...(waitingRow ?? {}) } as Partial<ProjectBundle["project"]>;
      setName(data.name ?? "");
      setDestination(data.destination || "");
      setDescription(data.description || "");
      setStartDate(data.start_date || "");
      setEndDate(data.end_date || "");
      setBudget(data.budget != null ? String(data.budget) : "");
      setCurrency(data.currency ?? "USD");
      setStatus(data.status ?? "active");
      setPtype(resolveType(data));
      setStartType(typeId(data));
    })();
  }, [projectId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (tripCap?.full) return setError("Free keeps one trip going at a time. Finish or delete it, or get Pro for more trips.");
    if (endDate && startDate && endDate < startDate) return setError("End date must be after the start date.");
    setSaving(true);
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user.id;
      if (!uid) throw new Error("Sign in again to save.");

      const row = {
        name: name.trim(),
        destination: kind === "personal_trip" ? destination.trim() || null : null,
        description: description.trim() || null,
        start_date: startDate || null,
        end_date: endDate || null,
        budget: budget ? Number(budget) : null,
        currency,
        status,
        // Only sent when it changed (or is not Home), so a database without the types migration keeps saving
        ...(kind === "home_project" && (projectId ? typeId({ project_type: ptype.key, type_label: ptype.label }) !== startType : true) ? typeColumns(ptype, !!projectId) : {}),
      };
      const api = makeRowApi(supabase);

      if (projectId) {
        await saveRow({ api, store: browserOutbox, userId: uid, table: "personal_projects", id: projectId, row, waiting: (await browserOutbox.list().catch(() => [])).find((i) => i.id === projectId) ?? null, label: row.name, summary: `${meta.label} · changed` });
        router.push(`${meta.path}/${projectId}`);
      } else {
        const saved = await saveRow({ api, store: browserOutbox, userId: uid, table: "personal_projects", row: { ...row, kind }, label: row.name, summary: `${meta.label} · new` });
        // A project that is still waiting has no page of its own yet, so go to the list, where it shows as waiting
        router.push(saved.queued ? meta.path : `${meta.path}/${saved.id}`);
      }
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save.");
      setSaving(false);
    }
  };

  return (
    <div className={`${PAGE_WIDTH.formColumn} p-4 md:p-8 pb-28`}>
      <BackLink href={projectId ? `${meta.path}/${projectId}` : meta.path}>{projectId ? "Back" : meta.plural}</BackLink>
      <PageHeader plain icon={kind === "home_project" ? <TileButton id="projects" icon={Hammer} tone="projects" /> : <TileButton id="travel" icon={Plane} tone="travel" />} title={projectId ? `Edit ${meta.noun}` : `New ${meta.noun}`} />
      <SetupCard icon={kind === "home_project" ? Hammer : Plane} title={projectId ? "Details" : `The ${meta.noun}`} help="Name, dates and budget" className="mt-4" bodyClassName="p-4 md:p-5">
          <OfflineNotice savedAt={savedAt} writable />
          {tripCap?.full ? (
            <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-50" data-testid="trip-limit">
              <p className="text-base font-bold">One trip at a time on Free</p>
              <p className="text-sm">Finish your current trip to start another, or get Pro to plan as many trips as you want.</p>
              <div className="flex flex-wrap gap-2"><Link href="/plans" className="inline-flex min-h-12 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground" data-testid="trip-limit-plans">See the plans</Link><Link href={meta.path} className="inline-flex min-h-12 items-center rounded-xl border px-4 text-sm font-bold">Back to my trips</Link></div>
            </div>
          ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Name</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} placeholder={kind === "home_project" ? "Kitchen renovation, car service" : "Family trip to Curaçao"} />
            </div>
            {kind === "home_project" && (
              <div className="space-y-2">
                <label className="text-sm font-medium" id="project-type-label">Type</label>
                <TypePicker value={ptype} onChange={setPtype} custom={customs} />
              </div>
            )}
            {kind === "personal_trip" && (
              <div className="space-y-2">
                <label className="text-sm font-medium">Destination</label>
                <Input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="City, Country" />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <label className="text-sm font-medium">Start date</label>
                <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">End date</label>
                <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <label className="text-sm font-medium">Budget <span className="font-normal text-muted-foreground">(optional)</span></label>
                <Input type="number" step="0.01" min="0" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="0.00" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Budget currency</label>
                <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Notes <span className="font-normal text-muted-foreground">(optional)</span></label>
              <textarea className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            {projectId && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={status === "completed"} onChange={(e) => setStatus(e.target.checked ? "completed" : "active")} />
                Mark as completed
              </label>
            )}
            {error && <Alert>{error}</Alert>}
            <Button type="submit" disabled={saving} className="w-full">{saving ? "Saving..." : projectId ? "Save changes" : `Create ${meta.noun}`}</Button>
          </form>
          )}
      </SetupCard>
    </div>
  );
}
