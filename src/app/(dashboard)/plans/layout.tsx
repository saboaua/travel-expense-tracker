import { titled } from "@/lib/page-title";
export async function generateMetadata() {
  return titled("Plans");
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
