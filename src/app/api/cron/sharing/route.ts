import { NextResponse } from "next/server";
import { cronGate } from "@/lib/cron-db";
import { notifyJobFailure } from "@/lib/telegram-alerts";

export const dynamic = "force-dynamic";

/**
 * Daily integrity check for partner sharing (see vercel.json). The database counts shares that should not exist
 * (no active pairing, a deleted card or trip, the wrong owner). If it finds any it switches sharing off for everyone
 * by itself and writes a critical "leak_blocked" security event; this job then tells the admins.
 */
export async function GET(req: Request) {
  const gate = cronGate(req);
  if ("error" in gate) return gate.error;
  const supabase = gate.db;
  try {
    const { data, error } = await supabase.rpc("sharing_integrity_check");
    if (error) {
      // Sharing was never set up (migration not run): nothing to check
      if (/does not exist|schema cache/i.test(error.message)) return NextResponse.json({ ok: true, skipped: true });
      throw new Error(error.message);
    }
    // Sharing history is kept 12 months (best effort: older installs may not have it yet)
    await supabase.rpc("share_activity_purge");
    const problems = Number(data) || 0;
    if (problems > 0) await notifyJobFailure(supabase, "Sharing integrity check (sharing was switched off)");
    return NextResponse.json({ ok: true, problems });
  } catch (e) {
    console.error("[cron] sharing", e instanceof Error ? e.message : e);
    await notifyJobFailure(supabase, "Sharing integrity check");
    return NextResponse.json({ error: "Job failed" }, { status: 500 });
  }
}
