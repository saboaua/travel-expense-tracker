import { NextResponse } from "next/server";
import { cronGate } from "@/lib/cron-db";
import { todayISO } from "@/lib/utils";
import { notifyJobFailure } from "@/lib/telegram-alerts";
import { pruneUpdates } from "@/lib/telegram-updates";
import { getBotConfig } from "@/lib/telegram";
import { runDocumentReminders, runTripReminders } from "@/lib/telegram-reminders";
import { runAdminHealth, runUserSummaries } from "@/lib/telegram-summary";

export const dynamic = "force-dynamic";

/** Daily job (see vercel.json): trip and document reminders to travellers, then the weekly summary (Mondays) to everyone and the health summary to admins. Vercel sends the CRON_SECRET. */
export async function GET(req: Request) {
  const gate = cronGate(req);
  if ("error" in gate) return gate.error;
  const supabase = gate.db;
  const today = todayISO();
  try {
    const reminders = await runTripReminders(supabase, today);
    const documents = await runDocumentReminders(supabase, today);
    const summaries = await runUserSummaries(supabase, today);
    const bot = await getBotConfig().catch(() => null);
    const healthSent = await runAdminHealth(supabase, today, { bot: { configured: !!bot, enabled: !!bot?.enabled } });
    await pruneUpdates(supabase);
    return NextResponse.json({ ok: true, today, reminders, documents, summaries, healthSent });
  } catch (e) {
    console.error("[cron] telegram", e instanceof Error ? e.message : e);
    await notifyJobFailure(supabase, "Telegram reminders");
    return NextResponse.json({ error: "Job failed" }, { status: 500 });
  }
}
