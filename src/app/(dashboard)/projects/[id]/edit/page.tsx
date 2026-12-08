"use client";

import { useParams } from "next/navigation";
import { BackLink } from "@/components/ui/page-header";
import { PageTitle } from "@/components/layout/PageTitle";
import { FolderKanban } from "lucide-react";
import { ProjectForm } from "@/components/projects/ProjectForm";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

export default function EditProjectPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-5 p-4 pb-28 md:p-8`}>
      <BackLink href={`/projects/${id}`}>Project</BackLink>
      <PageTitle title="Edit project" sub="Change the project or its client" icon={FolderKanban} tone="projects" />
      <ProjectForm id={id} />
    </div>
  );
}
