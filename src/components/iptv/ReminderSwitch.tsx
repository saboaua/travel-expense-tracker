"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { currentSubscription, enablePush, isRegistered, pushSupport, type PushSupport } from "@/lib/push-client";

/** For a login that only has the subscription page: turn phone reminders on or off (5 days, 2 days and the day it ends). */
export function ReminderSwitch() {
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { setSupport(pushSupport()); }, []);
  const load = useCallback(async () => {
    if (support !== "ok") return;
    const sub = await currentSubscription();
    setOn(Boolean(sub) && Notification.permission === "granted" && (await isRegistered(sub!.endpoint)));
  }, [support]);
  useEffect(() => { load(); }, [load]);

  async function change(v: boolean) {
    setBusy(true);
    setMsg("");
    try {
      if (v) {
        const out = await enablePush();
        if (out.ok) setOn(true); else setMsg(out.error);
      } else {
        const sub = await currentSubscription();
        if (sub) {
          await fetch("/api/push/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
          await sub.unsubscribe();
        }
        setOn(false);
      }
    } catch {
      setMsg("Could not change this. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (support === null) return null;
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm" data-testid="iptv-reminders" aria-label="Reminders">
      <div className="flex items-center gap-3">
        <Bell className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Remind me before it ends</span>
          <span className="block text-sm text-muted-foreground">
            {support === "ok" ? "A message on this device 5 days and 2 days before, and on the day it ends." : support === "needs-install" ? "Add this app to your Home Screen first, then come back and turn reminders on." : "This browser cannot show reminders. Try the installed app on your phone."}
          </span>
        </span>
        <Switch checked={on} label="Remind me before it ends" disabled={busy || support !== "ok"} onChange={change} />
      </div>
      {msg && <p role="alert" className="mt-2 text-sm text-destructive">{msg}</p>}
    </section>
  );
}
