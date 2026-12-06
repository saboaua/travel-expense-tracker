import { titled } from "@/lib/page-title";
export async function generateMetadata() {
  return titled("Pro plan settings");
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
