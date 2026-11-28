import { NextResponse } from "next/server";
import { claimOnce, sendPush } from "@/lib/push";
import { jsonError, noStore, withSharingUser } from "@/lib/sharing-server";

export const dynamic = "force-dynamic";

/** Tells the others in your household that you added to the shared list: one message every 30 minutes at most, naming you and never the items. */
export async function POST(request: Request) {
  return withSharingUser(request, { write: true }, async ({ supabase, userId }) => {
    const others = await supabase.rpc("household_others");
    if (others.error || !Array.isArray(others.data)) return NextResponse.json({ sent: 0 }, { headers: noStore });
    const prof = await supabase.from("profiles").select("first_name, full_name, email").eq("id", userId).maybeSingle();
    const p = (prof.data ?? {}) as { first_name?: string | null; full_name?: string | null; email?: string | null };
    const name = (p.first_name || (p.full_name ?? "").split(" ")[0] || (p.email ?? "").split("@")[0] || "").trim();
    const slot = Math.floor(Date.now() / (30 * 60 * 1000));
    let sent = 0;
    for (const other of others.data as string[]) {
      if (typeof other !== "string" || !(await claimOnce(other, `household-list:${userId}:${slot}`))) continue;
      sent += await sendPush(other, "householdList", "householdList", { item: name });
    }
    return NextResponse.json({ sent }, { headers: noStore });
  });
}
export const GET = () => jsonError("bad_action", 405);
