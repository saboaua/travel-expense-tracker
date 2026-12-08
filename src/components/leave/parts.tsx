import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { SetupCard } from "@/components/ui/setup-card";
import type { DayPart } from "@/lib/leave/days";
import { ROLE_LABEL, type Role } from "@/lib/leave/permissions";
import { cn } from "@/lib/utils";

/** An error or a confirmation line at the top of a form. */
export function Msg({ error, note, testId }: { error?: string | null; note?: string | null; testId?: string }) {
  if (error) return <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" data-testid={testId ? `${testId}-error` : "leave-error"}>{error}</p>;
  if (note) return <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" data-testid={testId ? `${testId}-note` : "leave-note"}>{note}</p>;
  return null;
}

/** A form or settings block: the shared blue-header SetupCard (icon, title, one line of help, a chip or action on the right). */
export function Panel({ title, children, testId, hint, icon, end, bodyClassName }: { title: string; children: React.ReactNode; testId?: string; hint?: string; icon?: LucideIcon; end?: React.ReactNode; bodyClassName?: string }) {
  return <SetupCard icon={icon} title={title} help={hint} end={end} bodyClassName={bodyClassName} data-testid={testId}>{children}</SetupCard>;
}

/** A small text action at the end of a list row ("Cancel", "Edit", "Reopen"). */
export function RowAction({ className, ...props }: Omit<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return <Button type="button" variant="ghost" className={cn("h-11 px-2 text-sm font-semibold text-primary hover:text-primary md:h-11", className)} {...props} />;
}

export function Field({ id, label, children, className }: { id: string; label: string; children: React.ReactNode; className?: string }) {
  return <div className={className}><label htmlFor={id} className="mb-1 block text-xs text-muted-foreground">{label}</label>{children}</div>;
}

/** "Days in between": the part of the day for every day between the first and the last (shown when the request spans three or more calendar days). */
export function MidPartField({ id, value, onChange, testId }: { id: string; value: DayPart; onChange: (v: DayPart) => void; testId?: string }) {
  return (
    <Field id={id} label="Days in between">
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value as DayPart)} className="h-12" data-testid={testId}><option value="full">Whole day</option><option value="am">Morning only</option><option value="pm">Afternoon only</option></Select>
      <p className="mt-1 text-xs text-muted-foreground">Every day between the first and last</p>
    </Field>
  );
}

const ROLE_TONE: Record<Role, string> = {
  owner: "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900",
  hr: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-100",
  approver: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-100",
  employee: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-100",
  view: "bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300",
};
export const RoleBadge = ({ role, label }: { role: Role; label?: string }) => <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold", ROLE_TONE[role])}>{label ?? ROLE_LABEL[role]}</span>;
export const Chip = ({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "good" | "warn" | "bad" }) => (
  <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold", tone === "good" ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" : tone === "warn" ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100" : tone === "bad" ? "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-100" : "border bg-card text-muted-foreground")}>{children}</span>
);
