import type { Metadata } from "next";
import { LinkPage } from "@/components/leave/link/LinkPage";

export const dynamic = "force-dynamic";

const VALID = /^[0-9a-f]{32,64}$/i;

// A private link: keep it out of search engines and do not pass it on in the Referer header.
// Adding the page to the Home Screen keeps this link (company name and logo come from the per-link manifest).
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  return {
    title: "Time off",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    ...(VALID.test(token) ? { manifest: `/api/leave/l/${token}/manifest`, appleWebApp: { capable: true, title: "Time off", statusBarStyle: "default" as const } } : {}),
  };
}

export default async function LeaveLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // A malformed address never reaches the server: it is shown the same "not available" screen
  return <LinkPage token={VALID.test(token) ? token : "invalid"} />;
}
