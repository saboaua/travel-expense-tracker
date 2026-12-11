import { cn } from "@/lib/utils";
import { initialsOf } from "@/lib/jobs/booking";

/** The business's logo, or a round placeholder with its initials when it has none. Used on the booking link and the client's tracking page. */
export function BusinessMark({ name, logo, className }: { name: string; logo?: string | null; className?: string }) {
  if (logo && /^data:image\/(png|jpeg|webp);base64,/.test(logo)) {
    // eslint-disable-next-line @next/next/no-img-element -- a small data URL stored with the business, nothing to optimise
    return <img src={logo} alt={`${name} logo`} className={cn("h-14 w-14 shrink-0 rounded-2xl border bg-white object-contain", className)} />;
  }
  return <span role="img" aria-label={`${name} logo`} className={cn("flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/10 text-lg font-bold text-primary", className)}>{initialsOf(name)}</span>;
}
