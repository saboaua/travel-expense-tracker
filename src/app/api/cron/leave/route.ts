import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { serviceClient } from "@/lib/push";
import { notifyJobFailure } from "@/lib/telegram-alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Daily: every business gets its closed days taken off, this year's days and carry-forward, and the half-year bonus. Each line is added once, so a repeat does nothing. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = serviceClient();
  if (!db) return NextResponse.json({ error: "Service role key missing" }, { status: 503 });
  const { data, error } = await db.rpc("leave_run_all");
  if (error) {
    if (/does not exist|schema cache|could not find the function/i.test(error.message)) return NextResponse.json({ ok: true, skipped: true });
    console.error("[cron] leave", error.message);
    await notifyJobFailure(db, "Vacation and sick leave").catch(() => {});
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, businesses: Number(data ?? 0) });
}
