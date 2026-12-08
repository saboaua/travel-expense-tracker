import { LeaveOrgPage } from "@/components/leave/LeaveOrgPage";

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; from?: string }> }) {
  const { id } = await params;
  const { tab, from } = await searchParams;
  return <LeaveOrgPage id={id} tab={tab} from={from} />;
}
