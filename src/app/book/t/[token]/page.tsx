import type { Metadata } from "next";
import { TrackingPage } from "@/components/jobs/TrackingPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your visit", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function TrackPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TrackingPage token={token} />;
}
