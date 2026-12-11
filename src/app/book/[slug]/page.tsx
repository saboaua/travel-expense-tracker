import type { Metadata } from "next";
import { BookingPage } from "@/components/jobs/BookingPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Book a visit", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function BookPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <BookingPage slug={slug} />;
}
