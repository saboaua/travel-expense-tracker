import type { LucideIcon } from "lucide-react";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";

/**
 * One block on the Profile page: the shared blue-header SetupCard with the old section props
 * (summary = the help line, badge = the chip on the right, description = a first line in the body).
 * It is always open; /profile#id still lands on the card because the id is on the section.
 */
export function AccountCard({ id, title, icon, summary, badge, description, children, className, testId }: {
  id: string; title: string; icon: LucideIcon; summary?: React.ReactNode;
  badge?: { text: string; tone?: "good" | "attention" | "neutral" } | null;
  description?: React.ReactNode; children: React.ReactNode; className?: string; testId?: string;
}) {
  return (
    <SetupCard id={id} data-testid={testId} icon={icon} title={title} help={summary || undefined} className={`scroll-mt-20 ${className ?? ""}`} end={badge ? <HeaderChip tone={badge.tone === "good" ? "good" : "plain"}>{badge.text}</HeaderChip> : undefined}>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      {children}
    </SetupCard>
  );
}
