import { Clock, LinkIcon, Lock, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BigIcon, CompanyHeader, Heading, PlainCard } from "@/components/leave/link/LinkShell";

/** A bad, replaced or removed link. It never names the company. */
export function GoneScreen() {
  return (
    <div className="space-y-4 pt-10" data-testid="link-gone">
      <BigIcon icon={LinkIcon} />
      <Heading title="This link is not available" sub="Ask your manager for a new one." />
      <p className="text-center text-xs text-muted-foreground">It may have been replaced by a newer link, or removed.</p>
    </div>
  );
}

/** Too many requests from this phone: a short pause, not the lock. */
export function ThrottledScreen() {
  return (
    <div className="space-y-4 pt-10" data-testid="link-throttled">
      <BigIcon icon={Clock} tone="warn" />
      <Heading title="Too many tries from this phone" sub="Please wait 15 minutes, then open your link again." />
      <PlainCard className="p-4 text-sm text-muted-foreground"><p>This is a safety pause and is not your fault. You do not need HR yet. If you still cannot get in after waiting, ask HR to reset your code.</p></PlainCard>
    </div>
  );
}

/** Five wrong codes: only the owner or HR can unlock it. */
export function LockedScreen({ org, logo, person, email }: { org: string | null; logo: string | null; person: string | null; email?: string | null }) {
  return (
    <div className="space-y-4" data-testid="link-locked">
      <CompanyHeader name={org} logo={logo} person={person} />
      <BigIcon icon={Lock} tone="bad" />
      <Heading title="Too many tries" sub={<>This page is locked to keep your time off safe. <b>Ask HR to reset it.</b></>} />
      <PlainCard className="space-y-3 p-4 text-sm">
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100">5 wrong codes in a row.</p>
        <p className="text-muted-foreground">HR or your manager can reset your code in a minute. Open this same link again afterwards and set up a new code.</p>
        {email && <Button variant="outline" block onClick={() => { window.location.href = `mailto:${email}`; }}><Mail className="h-4 w-4" aria-hidden="true" />Email HR</Button>}
      </PlainCard>
    </div>
  );
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="space-y-4 pt-10 text-center" data-testid="link-error">
      <Heading title="Could not load your page" sub="Check your connection and try again." />
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}
