import type { LucideIcon } from "lucide-react";
import { AccordionSection } from "@/components/ui/accordion";

/**
 * One block on the Profile page: a closed row with the brand-colour header (icon, title, one line, chip) that opens when tapped.
 * Put them inside an AccordionGroup so only one is open at a time; /profile#id opens it.
 */
export function AccountCard({ id, title, icon: Icon, summary, badge, description, children, className, testId }: {
  id: string; title: string; icon: LucideIcon; summary?: React.ReactNode;
  badge?: { text: string; tone?: "good" | "attention" | "neutral" } | null;
  description?: React.ReactNode; children: React.ReactNode; className?: string; testId?: string;
}) {
  return (
    <div data-testid={testId} className={className}>
      <AccordionSection id={id} title={title} icon={<Icon />} summary={summary} badge={badge} description={description}>{children}</AccordionSection>
    </div>
  );
}
