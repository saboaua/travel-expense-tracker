"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { cleanCustomerView, type CustomerView } from "@/lib/iptv";
import { todayISO } from "@/lib/utils";
import { ReminderSwitch } from "@/components/iptv/ReminderSwitch";
import { ClientSubscription } from "@/components/iptv/ClientSubscription";
import { PageTitle } from "@/components/layout/PageTitle";
import { StatusChip } from "@/components/ui/setup-card";
import { Tv } from "lucide-react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

export default function MySubscriptionPage() {
  const supabase = useMemo(() => createClient(), []);
  const today = useMemo(() => todayISO(), []);
  const [views, setViews] = useState<CustomerView[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    (async () => {
      const { data, error: e } = await supabase.rpc("my_iptv_subscriptions");
      if (e) return setError("Could not load your subscription. Try again in a moment.");
      setViews((Array.isArray(data) ? data : []).map(cleanCustomerView).filter((v): v is CustomerView => !!v));
    })();
  }, [supabase]);
  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-4 p-4 pb-28 md:p-8`}>
      <PageTitle title="My subscriptions" sub="Your service and when it ends" icon={Tv} tone="subscriptions" chips={views && views.length > 0 ? <StatusChip soft>{views.reduce((n, v) => n + v.subscriptions.length, 0)} active</StatusChip> : undefined} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!views && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {views && views.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">There is no subscription on this account right now. Contact your provider if you expected one.</p>}
      {views?.map((v, i) => <ClientSubscription key={i} view={v} today={today} />)}
      {views && views.length > 0 && <ReminderSwitch />}
    </div>
  );
}
