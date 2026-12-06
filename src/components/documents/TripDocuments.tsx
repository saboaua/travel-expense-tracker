"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FileText, Link2, Plus, Unlink } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { kindLabel } from "@/lib/documents";

type Doc = { id: string; kind: string; title: string; expiry_date: string | null };
type DocLink = { id: string; document_id: string };

/**
 * The documents on one trip, personal or business: passport, e-visa, driver's license. They are the ones you keep under Documents;
 * a trip only links to them, so the same file can sit on many trips. Hidden until the migration has been run.
 */
export function TripDocuments({ kind, tripId }: { kind: "personal" | "business"; tripId: string }) {
  const [state, setState] = useState<"loading" | "off" | "ready">("loading");
  const [all, setAll] = useState<Doc[]>([]);
  const [links, setLinks] = useState<DocLink[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const col = kind === "personal" ? "personal_trip_id" : "trip_id";

  const load = useCallback(async () => {
    try {
      const supabase = createClient();
      const [l, d] = await Promise.all([
        supabase.from("trip_document_links").select("id, document_id").eq(col, tripId),
        supabase.from("travel_documents").select("id, kind, title, expiry_date").order("title"),
      ]);
      if (l.error || d.error) return setState("off");
      setLinks((l.data ?? []) as DocLink[]); setAll((d.data ?? []) as Doc[]); setState("ready");
    } catch { setState("off"); }
  }, [col, tripId]);
  useEffect(() => { load(); }, [load]);

  if (state !== "ready") return null;
  const linked = new Set(links.map((l) => l.document_id));
  const mine = all.filter((d) => linked.has(d.id));
  const free = all.filter((d) => !linked.has(d.id));

  const add = async (docId: string) => {
    setError(null);
    const { data: { session } } = await createClient().auth.getSession();
    if (!session) return setError("Sign in again.");
    const { error: e } = await createClient().from("trip_document_links").insert({ user_id: session.user.id, document_id: docId, [col]: tripId });
    if (e) return setError("Could not link it. Try again.");
    load();
  };
  const remove = async (docId: string) => {
    const link = links.find((l) => l.document_id === docId);
    if (!link) return;
    const { error: e } = await createClient().from("trip_document_links").delete().eq("id", link.id);
    if (e) return setError("Could not remove it. Try again.");
    load();
  };

  return (
    <Card data-testid="trip-documents"><CardContent className="space-y-3 py-4">
      <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-primary" aria-hidden="true" /><h2 className="flex-1 text-[17px] font-extrabold">Documents</h2><Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="trip-docs-link"><Link2 className="h-4 w-4" aria-hidden="true" />Link a document</Button></div>
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {mine.length === 0 ? <p className="text-sm text-muted-foreground">Passport, e-visa, driver&apos;s license? Link them here so they are with this trip. They stay in your Documents, nothing is copied.</p> : (
        <ul className="divide-y" data-testid="trip-docs-list">
          {mine.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold">{d.title}</span><span className="block text-xs text-muted-foreground">{kindLabel(d.kind)}{d.expiry_date ? `, expires ${d.expiry_date}` : ""}</span></span>
              <Button variant="ghost" size="icon" aria-label={`Unlink ${d.title}`} onClick={() => remove(d.id)}><Unlink className="h-4 w-4" aria-hidden="true" /></Button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <BottomSheet title="Link a document" onClose={() => setOpen(false)} testId="trip-docs-sheet" tall>
          <div className="space-y-3">
            {free.length === 0 ? <p className="text-sm text-muted-foreground">{all.length === 0 ? "You have no documents yet." : "Every document is already linked."}</p> : (
              <ul className="divide-y">
                {free.map((d) => (
                  <li key={d.id}><Button type="button" variant="ghost" onClick={() => add(d.id)} className="h-auto min-h-14 w-full justify-start gap-3 py-2 text-left" data-testid={`trip-docs-add-${d.id}`}>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold">{d.title}</span><span className="block text-xs text-muted-foreground">{kindLabel(d.kind)}{d.expiry_date ? `, expires ${d.expiry_date}` : ""}</span></span>
                    <Plus className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  </Button></li>
                ))}
              </ul>
            )}
            <Link href="/documents" className="inline-flex min-h-11 items-center text-sm font-bold text-primary" data-testid="trip-docs-manage">Add a new document under Documents</Link>
          </div>
        </BottomSheet>
      )}
    </CardContent></Card>
  );
}
