import { CopyButton } from "@/components/iptv/CopyButton";
import type { SubView } from "@/lib/iptv";

/** The client's own box: its MAC address and the portal the admin set. Nothing when the view carries neither (the public share link). */
export function DeviceDetails({ sub }: { sub: Pick<SubView, "mac" | "portal"> }) {
  if (!sub.mac && !sub.portal) return null;
  return (
    <div data-testid="iptv-device">
      <p className="text-[13px] font-semibold text-muted-foreground">Your box</p>
      <div className="divide-y">
        {sub.mac && (
          <div className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0"><span className="block text-xs text-muted-foreground">MAC address</span><span className="block break-all font-mono text-[15px] font-semibold" data-testid="iptv-mac">{sub.mac}</span></span>
            <CopyButton value={sub.mac} label="MAC address" testId="iptv-copy-mac" />
          </div>
        )}
        {sub.portal && (
          <div className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0"><span className="block text-xs text-muted-foreground">Portal</span><span className="block break-all text-[15px] font-semibold" data-testid="iptv-portal">{sub.portal}</span></span>
            <CopyButton value={sub.portal} label="portal" testId="iptv-copy-portal" />
          </div>
        )}
      </div>
    </div>
  );
}
