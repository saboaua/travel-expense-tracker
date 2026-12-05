import { BusinessPlans } from "@/components/leave/BusinessPlans";
import { titled } from "@/lib/page-title";

export async function generateMetadata() {
  return titled("Business Pro plans");
}

export default function Page() {
  return <BusinessPlans />;
}
