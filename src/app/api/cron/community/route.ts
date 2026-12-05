import { NextResponse } from "next/server";
import { cronGate } from "@/lib/cron-db";
import { notifyJobFailure } from "@/lib/telegram-alerts";
import { nightlyShare } from "@/lib/community-nightly";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Nightly (see vercel.json): shares the latest prices of everyone who turned Community prices on, and announces new badge levels. */
export async function GET(req: Request) {
  const gate = cronGate(req);
  if ("error" in gate) return gate.error;
  const db = gate.db;
  try {
    const r = await nightlyShare(db);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("[cron] community nightly", e instanceof Error ? e.message : e);
    await notifyJobFailure(db, "Community prices nightly share").catch(() => {});
    return NextResponse.json({ error: "Job failed" }, { status: 500 });
  }
}
