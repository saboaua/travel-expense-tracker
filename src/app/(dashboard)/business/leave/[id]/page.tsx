import { LeaveOrgPage } from "@/components/leave/LeaveOrgPage";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; from?: string; ask_from?: string; ask_to?: string }> }) {
  const { id } = await params;
  const { tab, from, ask_from, ask_to } = await searchParams;
  return <LeaveOrgPage id={id} tab={tab} from={from} prefill={ISO.test(ask_from ?? "") && ISO.test(ask_to ?? "") ? { from: ask_from!, to: ask_to! } : undefined} />;
}
