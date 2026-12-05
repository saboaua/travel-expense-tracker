import { NextResponse } from "next/server";
import { cronGate } from "@/lib/cron-db";
import { sendReminderAlerts } from "@/lib/reminder-alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Call this every 5 minutes (a Supabase schedule or any pinger, with the cron secret or REMINDER_PING_SECRET) so reminder alerts arrive on time. The daily job also runs it. */
export async function GET(req: Request) {
  // The every-5-minutes ping from Supabase uses its own secret, so the daily jobs keep CRON_SECRET to themselves.
  const gate = cronGate(req, true);
  if ("error" in gate) return gate.error;
  const db = gate.db;
  try {
    return NextResponse.json({ sent: await sendReminderAlerts(db, new Date()) });
  } catch (e) {
    console.error("[cron] reminder-alerts", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
