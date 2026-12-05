import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/supabase/session";
import { rateLimit } from "@/lib/rate-limit";
import { serviceDb, loadSettings } from "@/lib/btc-server";
import { isPayPeriod, userReference } from "@/lib/payments";
import { BUSINESS_PLAN_COLS, planPrice, type BusinessPlan } from "@/lib/leave/business-plans";

export const dynamic = "force-dynamic";

/** Body: { planId, period }. "I have paid" by bank transfer for a Business Pro plan. The amount always comes from the plan, never from the browser. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await rateLimit(`biz-plan-pay:${user.id}`, 20, 3600))) return NextResponse.json({ error: "Too many tries. Try again in a while." }, { status: 429 });
  const body = await request.json().catch(() => ({}));
  const planId = typeof body.planId === "string" ? body.planId : "";
  if (!planId || !isPayPeriod(body.period)) return NextResponse.json({ error: "Choose a plan and monthly or yearly." }, { status: 400 });
  const db = serviceDb();
  if (!db) return NextResponse.json({ error: "Payments are not available right now." }, { status: 503 });
  const { data: row } = await db.from("leave_business_plans").select(BUSINESS_PLAN_COLS).eq("id", planId).eq("active", true).maybeSingle();
  if (!row) return NextResponse.json({ error: "That plan is no longer offered." }, { status: 404 });
  const amount = planPrice(row as unknown as BusinessPlan, body.period);
  if (!(amount > 0)) return NextResponse.json({ error: "That plan has no price for this period." }, { status: 400 });
  const settings = await loadSettings(db);
  if (!settings || settings.accounts.length === 0) return NextResponse.json({ error: "Payment details are not set up yet. Ask your admin." }, { status: 400 });
  const { error } = await db.from("plan_payments").insert({ user_id: user.id, period: body.period, amount, currency: settings.currency, method: "other", reference: userReference(user.id, "business"), status: "pending", kind: "business", business_plan_id: planId });
  if (error && error.code !== "23505") return NextResponse.json({ error: "Could not send. Try again." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
