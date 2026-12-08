import { Lock, LinkIcon } from "lucide-react";
import { initialsOf } from "@/lib/leave/card";
import { cn } from "@/lib/utils";

/** The company's logo from the state answer, or a tile with its initials. The brand name is never written here: only the company's own name is shown. */
export function OrgMark({ name, logo, className }: { name?: string | null; logo?: string | null; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (logo) return <img src={logo} alt="" className={cn("shrink-0 rounded-2xl border bg-white object-contain p-1", className)} data-testid="link-logo" />;
  return <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center rounded-2xl bg-primary text-lg font-extrabold text-primary-foreground", className)} data-testid="link-logo-initials">{name ? initialsOf(name) : <LinkIcon className="h-1/2 w-1/2" />}</span>;
}

/** The narrow single column every link screen sits in. */
export function LinkColumn({ children, className }: { children: React.ReactNode; className?: string }) {
  return <main className={cn("mx-auto min-h-screen w-full max-w-[440px] space-y-4 px-4 pb-10 pt-8", className)} data-testid="link-page">{children}</main>;
}

/** Centered company block above the first-visit and code screens: logo, name, "Time off for Shaira Ras". */
export function CompanyHeader({ name, logo, person }: { name?: string | null; logo?: string | null; person?: string | null }) {
  return (
    <div className="flex flex-col items-center gap-1 text-center" data-testid="link-company">
      <OrgMark name={name} logo={logo} className="h-14 w-14" />
      {name && <b className="mt-1 text-base font-bold">{name}</b>}
      {person && <span className="text-sm text-muted-foreground">Time off for {person}</span>}
    </div>
  );
}

/** The signed-in top bar: logo, company, person, and the "Signed in" chip. */
export function HomeHeader({ name, logo, person }: { name?: string | null; logo?: string | null; person?: string | null }) {
  return (
    <div className="flex items-center gap-3" data-testid="link-home-header">
      <OrgMark name={name} logo={logo} className="h-10 w-10 !rounded-xl text-sm" />
      <div className="min-w-0 flex-1"><b className="block truncate text-sm font-bold">{name ?? "Time off"}</b><span className="block truncate text-xs text-muted-foreground">{person ? `${person} · time off` : "Time off"}</span></div>
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-semibold text-muted-foreground"><Lock className="h-3 w-3" aria-hidden="true" />Signed in</span>
    </div>
  );
}

/** Title block: an optional small chip, the h1 and one plain line. */
export function Heading({ chip, title, sub, icon }: { chip?: string; title: string; sub?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="space-y-2 text-center">
      {icon}
      {chip && <span className="inline-flex rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{chip}</span>}
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Two bars that show how far along the first-visit steps are. */
export function StepBar({ step }: { step: 1 | 2 }) {
  return <div className="flex gap-2" role="img" aria-label={`Step ${step} of 2`}><i className="h-1.5 flex-1 rounded-full bg-primary" /><i className={cn("h-1.5 flex-1 rounded-full", step === 2 ? "bg-primary" : "bg-muted")} /></div>;
}

/** A large round icon for the "not available" and "locked" screens. */
export function BigIcon({ icon: Icon, tone = "plain" }: { icon: React.ComponentType<{ className?: string }>; tone?: "plain" | "bad" | "warn" }) {
  return <span aria-hidden="true" className={cn("mx-auto flex h-16 w-16 items-center justify-center rounded-full", tone === "bad" ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200" : tone === "warn" ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" : "bg-muted text-muted-foreground")}><Icon className="h-8 w-8" /></span>;
}

/** A white card without the blue header, for the code prompt, short notices and one-row lists. */
export function PlainCard({ children, className, ...rest }: { children: React.ReactNode; className?: string; "data-testid"?: string }) {
  return <section className={cn("overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-sm", className)} {...rest}>{children}</section>;
}
