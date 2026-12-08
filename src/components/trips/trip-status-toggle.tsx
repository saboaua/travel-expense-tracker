"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Flag } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { createClient } from "@/lib/supabase/client";
import { useConfirm } from "@/components/ui/confirm";
import { makeRowApi, saveRow } from "@/lib/row-outbox";
import { browserOutbox } from "@/lib/outbox";

/**
 * Close/reopen a trip. The tone tells the story: a trip whose dates have passed but is still open
 * is highlighted, because receipts may still be arriving.
 */
export function TripStatusToggle({
  tripId,
  status,
  ended,
  endLabel,
}: {
  tripId: string;
  status: string;
  /** The trip's end date is in the past */
  ended?: boolean;
  endLabel?: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const supabase = createClient();
  const [completed, setCompleted] = useState(status === "completed");
  const [saving, setSaving] = useState(false);

  const onChange = async (next: boolean) => {
    setCompleted(next);
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in again to update the trip.");
      await saveRow({
        api: makeRowApi(supabase), store: browserOutbox, userId: session.user.id, table: "trips", id: tripId,
        row: { status: next ? "completed" : "active", updated_at: new Date().toISOString() },
        waiting: (await browserOutbox.list().catch(() => [])).find((i) => i.id === tripId) ?? null,
        label: next ? "Trip complete" : "Trip reopened", summary: "Trip · status",
      });
    } catch (err) {
      setSaving(false);
      setCompleted(!next);
      await confirm({ title: "Could not update the trip", message: err instanceof Error ? err.message : "Could not update the trip.", confirmLabel: "OK", hideCancel: true });
      return;
    }
    setSaving(false);
    router.refresh();
  };

  const pastOpen = !completed && !!ended;
  const title = completed ? "Trip complete" : pastOpen ? `Trip ended ${endLabel || ""}`.trim() : "Mark trip complete";
  const text = completed
    ? "All invoices are in. This trip is closed."
    : pastOpen
      ? "Still open so late receipts can be added. Turn this on when every receipt has been uploaded."
      : "Turn on when every receipt has been uploaded.";
  // Green and amber only say something: done, or past its end date and still open
  const box = completed ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/30" : pastOpen ? "border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/30" : "";
  const Icon = completed ? CheckCircle2 : pastOpen ? AlertTriangle : null;
  const iconTone = completed ? "text-emerald-600" : pastOpen ? "text-amber-600" : "text-muted-foreground";

  return (
    <SetupCard icon={Flag} title="Status" help={completed ? "Complete: no more receipts" : "Active: receipts can still be added"} end={<HeaderChip tone={completed ? "good" : "plain"}>{completed ? "Complete" : "Active"}</HeaderChip>}>
      <div className={`flex items-center justify-between gap-4 rounded-xl border p-3 ${box}`}>
        <div className="flex min-w-0 items-start gap-3">
          {Icon && <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconTone}`} aria-hidden="true" />}
          <div className="min-w-0">
            <p className="font-medium">{title}</p>
            <p className="text-sm text-muted-foreground">{text}</p>
          </div>
        </div>
        <Switch checked={completed} onChange={onChange} label="Trip complete" disabled={saving} />
      </div>
    </SetupCard>
  );
}
