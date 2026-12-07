import { ROLE_LABEL, type Role } from "@/lib/leave/permissions";
import { cn } from "@/lib/utils";

/** An error or a confirmation line at the top of a form. */
export function Msg({ error, note, testId }: { error?: string | null; note?: string | null; testId?: string }) {
  if (error) return <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" data-testid={testId ? `${testId}-error` : "leave-error"}>{error}</p>;
  if (note) return <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" data-testid={testId ? `${testId}-note` : "leave-note"}>{note}</p>;
  return null;
}

export function Panel({ title, children, testId, hint }: { title: string; children: React.ReactNode; testId?: string; hint?: string }) {
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4" data-testid={testId}>
      <div><b className="block text-[15px]">{title}</b>{hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}</div>
      {children}
    </section>
  );
}

export function Field({ id, label, children, className }: { id: string; label: string; children: React.ReactNode; className?: string }) {
  return <div className={className}><label htmlFor={id} className="mb-1 block text-xs text-muted-foreground">{label}</label>{children}</div>;
}

const ROLE_TONE: Record<Role, string> = {
  owner: "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900",
  hr: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-100",
  approver: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-100",
  employee: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-100",
  view: "bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300",
};
export const RoleBadge = ({ role, label }: { role: Role; label?: string }) => <span className={cn("inline-flex rounded-md px-2 py-0.5 text-xs font-semibold", ROLE_TONE[role])}>{label ?? ROLE_LABEL[role]}</span>;
export const Chip = ({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "good" | "warn" }) => (
  <span className={cn("inline-flex rounded-md px-2 py-0.5 text-xs font-medium", tone === "good" ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" : tone === "warn" ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100" : "bg-muted text-foreground")}>{children}</span>
);
