"use client";

import { useEffect, useMemo, useState } from "react";
import { CloudOff, Download, FileText, RefreshCw, Trash2, UploadCloud } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isExpense, type QueuedExpense } from "@/lib/offline-queue";
import { browserOutbox, type OutboxItem } from "@/lib/outbox";
import { useOutbox } from "@/lib/use-outbox";
import { SYNC_NOW_EVENT } from "@/lib/sync-event";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BackLink } from "@/components/ui/page-header";
import { HeaderChip, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { PageTitle } from "@/components/layout/PageTitle";
import { useConfirm } from "@/components/ui/confirm";
import { DuplicateList } from "@/components/DuplicateList";
import { formatCurrency } from "@/lib/utils";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

function Thumb({ blob }: { blob: Blob }) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  // eslint-disable-next-line @next/next/no-img-element -- a local blob URL, not a remote image
  return <img src={url} alt="Receipt photo" className="h-16 w-16 shrink-0 rounded-lg border object-cover" />;
}

export default function PendingPage() {
  const supabase = useMemo(() => createClient(), []);
  const confirm = useConfirm();
  const [userId, setUserId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(true);
  const [tripNames, setTripNames] = useState<Record<string, string>>({});
  const { items, loaded } = useOutbox(userId);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user.id ?? null);
      setReady(true);
    });
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, [supabase]);

  useEffect(() => {
    const ids = [...new Set(items.filter(isExpense).map((i) => i.tripId))];
    if (ids.length === 0 || !navigator.onLine) return;
    supabase.from("trips").select("id, name").in("id", ids).then(({ data }) => {
      if (data) setTripNames(Object.fromEntries(data.map((t: { id: string; name: string }) => [t.id, t.name])));
    });
  }, [items, supabase]);

  const retry = async (item: OutboxItem, keepDuplicate = false) => {
    const reset = { status: "pending" as const, attempts: 0, error: null };
    if (isExpense(item)) {
      const next: QueuedExpense = { ...item, ...reset, duplicates: undefined, duplicateOk: keepDuplicate || item.duplicateOk };
      await browserOutbox.put(next);
    } else {
      await browserOutbox.put({ ...item, ...reset });
    }
    window.dispatchEvent(new Event(SYNC_NOW_EVENT));
  };

  const discard = async (item: OutboxItem) => {
    const ok = await confirm({
      title: isExpense(item) ? "Discard this receipt?" : "Discard this change?",
      message: "It has not been saved to your account yet, so it will be gone for good.",
      confirmLabel: "Discard",
      destructive: true,
    });
    if (ok) await browserOutbox.remove(item.id);
  };

  const download = (item: QueuedExpense) => {
    if (!item.image) return;
    const url = URL.createObjectURL(item.image);
    const a = document.createElement("a");
    a.href = url;
    a.download = item.imageName || `receipt-${item.expenseDate}.jpg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-4 p-4 pb-28 md:p-8`}>
      <div>
        <BackLink href="/" className="mb-3">Home</BackLink>
        <PageTitle title="Waiting to sync" sub="Changes saved on this device while offline. They upload automatically when you are connected." icon={UploadCloud} tone="data" chips={ready && loaded ? <StatusChip soft>{items.length === 0 ? "All saved" : `${items.length} waiting`}</StatusChip> : undefined} />
      </div>

      {!online && (
        <Alert variant="warning">
          <span className="inline-flex items-center gap-2"><CloudOff className="h-4 w-4" /> You are offline. Nothing is lost; these will upload when your connection returns.</span>
        </Alert>
      )}

      {ready && loaded && items.length === 0 && (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Nothing is waiting. Everything is saved to your account.
          </CardContent>
        </Card>
      )}

      {items.filter((i) => !isExpense(i)).map((item) => (
        <SetupCard key={item.id} icon={RefreshCw} title={item.label || "Change"} help={item.summary || undefined} end={<HeaderChip>{item.status === "pending" ? "Pending" : item.status === "conflict" ? "Needs attention" : "Failed"}</HeaderChip>}>
          <div className="space-y-3">
            {item.error && <Alert>{item.error}</Alert>}
            <div className="flex flex-wrap gap-2">
              {item.status !== "conflict" && (
                <Button type="button" size="sm" variant="outline" className="gap-1" disabled={!online} onClick={() => retry(item)}>
                  <RefreshCw className="h-4 w-4" /> {item.status === "failed" ? "Try again" : "Sync now"}
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => discard(item)}>
                <Trash2 className="h-4 w-4" /> Discard
              </Button>
            </div>
          </div>
        </SetupCard>
      ))}

      {items.filter(isExpense).map((item) => (
        <SetupCard key={item.id} icon={FileText} title={item.merchant || "Receipt"} help={`${formatCurrency(item.amount, item.currency)} · ${item.category} · ${item.expenseDate}`} end={<HeaderChip>{item.status === "pending" ? "Pending" : item.status === "duplicate" ? "Possible duplicate" : item.status === "conflict" ? "Needs attention" : "Failed"}</HeaderChip>}>
          <div className="space-y-3">
            <div className="flex items-start gap-3">
              {item.image && <Thumb blob={item.image} />}
              <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">Trip: {tripNames[item.tripId] ?? "…"}</p>
            </div>

            {item.status === "duplicate" && item.duplicates ? (
              <Alert variant="warning" className="space-y-3">
                <p className="font-medium">This looks like a receipt you already saved.</p>
                <DuplicateList matches={item.duplicates} />
              </Alert>
            ) : (
              item.error && <Alert>{item.error}</Alert>
            )}

            <div className="flex flex-wrap gap-2">
              {item.status === "duplicate" && (
                <Button type="button" size="sm" variant="outline" className="gap-1" disabled={!online} onClick={() => retry(item, true)}>
                  <RefreshCw className="h-4 w-4" /> Keep it anyway
                </Button>
              )}
              {item.status !== "conflict" && item.status !== "duplicate" && (
                <Button type="button" size="sm" variant="outline" className="gap-1" disabled={!online} onClick={() => retry(item)}>
                  <RefreshCw className="h-4 w-4" /> {item.status === "failed" ? "Try again" : "Sync now"}
                </Button>
              )}
              {item.status === "conflict" && item.image && (
                <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => download(item)}>
                  <Download className="h-4 w-4" /> Save photo
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => discard(item)}>
                <Trash2 className="h-4 w-4" /> Discard
              </Button>
            </div>
          </div>
        </SetupCard>
      ))}
    </div>
  );
}
