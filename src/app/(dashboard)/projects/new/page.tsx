import { BackLink } from "@/components/ui/page-header";
import { PageTitle } from "@/components/layout/PageTitle";
import { FolderKanban } from "lucide-react";
import { ProjectForm } from "@/components/projects/ProjectForm";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

export const metadata = { title: "New project" };

export default function NewProjectPage() {
  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-5 p-4 pb-28 md:p-8`}>
      <BackLink href="/projects">Projects</BackLink>
      <PageTitle title="New project" sub="A client, a budget if you have one, and the receipts you spend on it" icon={FolderKanban} tone="projects" />
      <ProjectForm />
    </div>
  );
}
