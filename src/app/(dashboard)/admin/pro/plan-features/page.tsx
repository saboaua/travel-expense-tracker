import { redirect } from "next/navigation";

export const metadata = { title: "Pro plan" };

/** This part now opens from the Plans tab. The old address keeps working. */
export default function Old() {
  redirect("/admin/pro");
}
