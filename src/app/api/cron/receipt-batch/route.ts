import { NextResponse } from "next/server";
import { after } from "next/server";
import { cronGate } from "@/lib/cron-db";
import { notifyJobFailure } from "@/lib/telegram-alerts";
import { batchTick } from "@/lib/receipt-batch";
import { supabaseDeps, supabaseStore } from "@/lib/receipt-batch-db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The community receipts batch worker. Its own overnight slot (see vercel.json), also called by the admin's "Start a run now" and by itself:
 * a step reads receipts for about 30 seconds, and when more are waiting it calls the next step, so a big batch is read without the 60 second
 * limit and without anyone keeping a page open. Only one step works at a time (the run is locked). Photos past their limit are deleted every step.
 */
export async function GET(req: Request) {
  const gate = cronGate(req);
  if ("error" in gate) return gate.error;
  const db = gate.db;
  try {
    const r = await batchTick(supabaseStore(db), supabaseDeps(db), { budgetMs: 30000 });
    if (r.more) {
      const next = `${new URL(req.url).origin}/api/cron/receipt-batch`;
      after(async () => { await fetch(next, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }).catch(() => {}); });
    }
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("[cron] receipt batch", e instanceof Error ? e.message : e);
    await notifyJobFailure(db, "Community receipts batch reading").catch(() => {});
    return NextResponse.json({ error: "Job failed" }, { status: 500 });
  }
}
