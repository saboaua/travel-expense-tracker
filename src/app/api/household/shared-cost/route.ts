import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendPush, pushName } from "@/lib/push";
import { jsonError, noStore, withSharingUser } from "@/lib/sharing-server";
import { sharedCostJob } from "@/lib/shared-cost-job";
import { todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TYPES = ["sent", "received", "remind"] as const;

/**
 * After you mark your share as sent, record a payment received, or tap "Send a friendly reminder": tells the other person (never an amount)
 * and, when the month is now received, checks off the reminder that was made for it. The money itself was saved by the database functions.
 * body: { type, month: "YYYY-MM-01", to?: userId }  (to = who gets the message; omitted = the others in the household)
 */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as { type?: string; month?: string; to?: string };
  return withSharingUser(request, { write: true }, async ({ supabase, userId }) => {
    if (!TYPES.includes(b.type as (typeof TYPES)[number]) || typeof b.month !== "string" || !/^\d{4}-\d{2}-01$/.test(b.month)) return jsonError("bad_request", 400);
    const others = await supabase.rpc("household_others");
    const list = Array.isArray(others.data) ? (others.data as string[]) : [];
    const targets = b.to ? list.filter((u) => u === b.to) : list;
    if (!targets.length) return NextResponse.json({ sent: 0 }, { headers: noStore });
    const name = (await pushName(userId)) || "Your partner";
    let sent = 0;
    for (const t of targets) sent += await sendPush(t, "sharedCost", "reminders", { sharedCost: { type: b.type as "sent" | "received" | "remind", month: b.month!, name } }, { today: todayISO() });
    // a received payment may close the month: check off the reminder
    if (b.type === "received" && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
      const led = await supabase.rpc("household_ledger", { p_months: 1 });
      const id = (led.data as { household_id?: string } | null)?.household_id;
      if (id) await sharedCostJob(db, todayISO(), id).catch(() => 0);
    }
    return NextResponse.json({ sent }, { headers: noStore });
  });
}
export const GET = () => jsonError("bad_action", 405);
