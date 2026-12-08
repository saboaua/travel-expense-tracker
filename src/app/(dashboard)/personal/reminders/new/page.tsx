import { PageShell } from "@/components/layout/PageShell";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { IconTile } from "@/components/ui/icon-tile";
import { Bell } from "lucide-react";
import { ReminderForm } from "@/components/reminders/ReminderForm";

export const metadata = { title: "New reminder" };

export default function NewReminderPage() {
  return (
    <PageShell size="wide" className="pb-28 md:pb-8">
      <BackLink href="/personal/reminders">Reminders</BackLink>
      <PageHeader plain icon={<IconTile tone="notifications" className="h-11 w-11"><Bell className="h-[22px] w-[22px]" /></IconTile>} title="New reminder" description="Pick a day and an alert." />
      <ReminderForm />
    </PageShell>
  );
}
