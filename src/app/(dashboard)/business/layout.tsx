import { titled } from "@/lib/page-title";

export async function generateMetadata() { return titled("Business"); }
export default function BusinessLayout({ children }: { children: React.ReactNode }) { return children; }
