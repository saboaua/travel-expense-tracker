import type { Metadata } from "next";
import { ReportPage } from "@/components/jobs/ReportPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your service report", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ReportPage token={token} />;
}
