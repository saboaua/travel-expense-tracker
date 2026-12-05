import { LeaveOrgPage } from "@/components/leave/LeaveOrgPage";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeaveOrgPage id={id} />;
}
