"use client";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { DeviceDetails } from "@/components/iptv/DeviceDetails";
import { breakdown, clientRenewalMessage, contactUrl, daysLabel, daysLeft, frequencyLabel, urgencyOf, type SubView } from "@/lib/iptv";
import { cn } from "@/lib/utils";

const bar: Record<string, string> = { expired: "bg-red-500", now: "bg-red-500", soon: "bg-amber-500", ok: "bg-emerald-500" };

/** The popup of one IPTV subscription from the person's provider: plan, time left, their box (MAC and portal), renewals. */
export function IptvSheet({ sub, owner, contact, today, onClose }: { sub: SubView; owner: string; contact: string | null; today: string; onClose: () => void }) {
  const days = daysLeft(sub.expire_date, today);
  const u = urgencyOf(days);
  const b = breakdown(sub.expire_date, today);
  const total = Math.max(1, daysLeft(sub.expire_date, sub.date_subscribed || sub.expire_date));
  const pct = Math.max(2, Math.min(100, Math.round((Math.max(0, days) / total) * 100)));
  const reach = contactUrl(contact, clientRenewalMessage(owner, sub.plan));
  const named = owner && owner !== "your provider";
  return (
    <BottomSheet title={`IPTV · ${sub.plan}`} onClose={onClose} testId="iptv-sheet" tall>
      <div className="space-y-3">
        <p className="text-[13px] text-muted-foreground" data-testid="iptv-sheet-from">Provided by {named ? owner : "your provider"}{sub.frequency ? ` · ${frequencyLabel(sub.frequency)} plan` : ""}{sub.model ? ` · ${sub.model}` : ""}</p>
        <p className="rounded-lg bg-muted px-3 py-2 text-xs leading-snug text-muted-foreground">Managed by your provider. It is not one of your own subscriptions, so it is not in your monthly total.</p>
        <div className="rounded-xl bg-muted/60 p-3">
          <p className="flex justify-between gap-3 text-[13px]"><span className="text-muted-foreground">{b.expired ? "Ended" : "Ends"} {sub.expire_date}</span><span className="font-semibold" data-testid="iptv-sheet-left">{days < 0 ? `Ended ${-days} day${days === -1 ? "" : "s"} ago` : daysLabel(days)}</span></p>
          <span className="mt-2 block h-1.5 rounded bg-background"><span className={cn("block h-1.5 rounded", bar[u])} style={{ width: `${pct}%` }} /></span>
        </div>
        <DeviceDetails sub={sub} />
        {sub.history.length > 0 && (
          <div>
            <p className="text-[13px] font-semibold text-muted-foreground">Renewals</p>
            <div className="divide-y">
              {sub.history.map((h, i) => <p key={i} className="flex justify-between gap-3 py-2 text-[13px]"><span>Renewed {h.renewed_on}</span><span className="text-muted-foreground">{h.expires_after ? `until ${h.expires_after}` : ""}</span></p>)}
            </div>
          </div>
        )}
        {(u === "expired" || u === "now" || u === "soon") && (
          reach
            ? <a href={reach} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground" data-testid="iptv-sheet-renew">Message {named ? owner : "your provider"} to renew</a>
            : <p className="text-sm font-semibold">Contact {named ? owner : "your provider"} to renew.</p>
        )}
      </div>
    </BottomSheet>
  );
}
