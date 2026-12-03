import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { createClient } from "@supabase/supabase-js";
import { notifyJobFailure } from "@/lib/telegram-alerts";
import { flushHeldPushes, sendPush } from "@/lib/push";
import { budgetAlerts, monthlyRecaps, gamblingAlerts, paymentDayAlerts, yearlyBillAlerts, utilityReminders, documentsExpiring, flightsTomorrow, tripStartingSoon, tripsEnded, checklistReminders, entryCardReminders } from "@/lib/push-reminders";
import { SUBSCRIPTION_COLS } from "@/lib/columns";
import { dueForReminder as dueSubs, nextDue, type Sub } from "@/lib/subscriptions";
import { dueForReminder as dueClients, dueNotices, noticeKey, NOTICE_STEPS } from "@/lib/iptv";
import { recordAutoCardPayments } from "@/lib/credit-card-job";
import { pendingToNudge } from "@/lib/iptv-money";
import { sharedCostJob } from "@/lib/shared-cost-job";
import { payScheduledBills } from "@/lib/bill-autopay";
import { priceDropAlerts } from "@/lib/price-watch-check";
import { sendReminderAlerts } from "@/lib/reminder-alerts";
import { daysBetween, todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily: one phone alert per person who has a subscription payment coming up inside the days they chose, and one to each
 * admin when IPTV clients are within 15 days of expiring. Each date is reminded once (reminded_for). Travellers get one alert 3 days and 1 day before a trip starts, one the day before a flight, and one after a trip ends.
 * Documents about to expire are reminded once per step. With the person's "details" style the alert names the trip, flight or subscription (never an amount, number or code); with "private" it only says something is coming up. Email is not sent: the app has no email service.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ error: "Service role key missing" }, { status: 503 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const today = todayISO();
  try {
    // bills your bank pays by itself are marked paid on their day, before the reminders look at what is still open
    await payScheduledBills(db, today).catch((e) => { console.error("[cron] bill autopay", e instanceof Error ? e.message : e); });
    // the credit card payment the bank takes on its day is recorded
    await recordAutoCardPayments(db, today).catch((e) => { console.error("[cron] card autopay", e instanceof Error ? e.message : e); });
    // shared household costs: a reminder for whoever has a share to send, friendly follow-ups, and checked off when received
    await sharedCostJob(db, today).catch((e) => { console.error("[cron] shared costs", e instanceof Error ? e.message : e); });
    // These two run on their own: they run first and on their own: a failure in the older reminders below must not lose them, and a failure here must not lose those
    const utilities = await utilityReminders(db, today).catch((e) => { console.error("[cron] utility reminders", e instanceof Error ? e.message : e); return -1; });
    const budgets = await budgetAlerts(db, today).catch((e) => { console.error("[cron] budget alerts", e instanceof Error ? e.message : e); return -1; });
    const recaps = await monthlyRecaps(db, today).catch((e) => { console.error("[cron] monthly recaps", e instanceof Error ? e.message : e); return -1; });
    const priceDrops = await priceDropAlerts(db, today).catch((e) => { console.error("[cron] price drop alerts", e instanceof Error ? e.message : e); return -1; });
    const gambling = await gamblingAlerts(db, today).catch((e) => { console.error("[cron] gambling alerts", e instanceof Error ? e.message : e); return -1; });
    const yearly = await yearlyBillAlerts(db, today).catch((e) => { console.error("[cron] yearly bill alerts", e instanceof Error ? e.message : e); return -1; });
    const payments = await paymentDayAlerts(db, today).catch((e) => { console.error("[cron] payment day alerts", e instanceof Error ? e.message : e); return -1; });
    await sendReminderAlerts(db, new Date()).catch((e) => { console.error("[cron] reminder alerts", e instanceof Error ? e.message : e); });
    let people = 0;
    const subs = await db.from("subscriptions").select(`user_id, reminded_for, ${SUBSCRIPTION_COLS}`).eq("status", "active").limit(5000);
    if (subs.error && !/does not exist|schema cache/i.test(subs.error.message)) throw new Error(subs.error.message);
    const byUser = new Map<string, (Sub & { user_id: string })[]>();
    for (const r of (subs.data ?? []) as unknown as (Sub & { user_id: string })[]) {
      const row = { ...r, price: Number(r.price), price_history: Array.isArray(r.price_history) ? r.price_history : [] };
      byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), row]);
    }
    for (const [userId, list] of byUser) {
      const due = dueSubs(list, today);
      if (!due.length) continue;
      await sendPush(userId, "subscription", "reminders", { subscriptions: due.map((s) => ({ name: s.name, due: nextDue(s, today) })), days: Math.max(0, daysBetween(today, nextDue(due[0], today))) }, { today });
      people++;
      for (const s of due) await db.from("subscriptions").update({ reminded_for: nextDue(s, today) }).eq("id", s.id);
    }

    let clients = 0;
    const iptv = await db.from("iptv_clients").select("id, expire_date, reminded_for").limit(5000);
    if (iptv.error && !/does not exist|schema cache/i.test(iptv.error.message)) throw new Error(iptv.error.message);
    const dueC = dueClients(((iptv.data ?? []) as { id: string; expire_date: string; reminded_for: string | null }[]), today);
    if (dueC.length) {
      const { data: admins } = await db.from("profiles").select("id").eq("role", "admin");
      const first = [...dueC].sort((a, b) => a.expire_date.localeCompare(b.expire_date))[0].expire_date;
      for (const a of admins ?? []) await sendPush(a.id as string, "iptv", "iptv", { count: dueC.length, date: first }, { today });
      for (const c of dueC) await db.from("iptv_clients").update({ reminded_for: c.expire_date }).eq("id", c.id);
      clients = dueC.length;
    }
    // 5 days, 2 days and the day it ends: every admin, and the client when the subscription is linked to an account. Own query so a missing column cannot stop the 15-day reminder above.
    let notices = 0;
    const steps = await db.from("iptv_clients").select("id, customer_id, plan, model, expire_date, reminded_steps").limit(5000);
    if (steps.error && !/does not exist|schema cache/i.test(steps.error.message)) console.error("[cron] iptv steps", steps.error.message);
    const dueN = steps.error ? [] : dueNotices(((steps.data ?? []) as { id: string; customer_id: string | null; plan: string; model: string | null; expire_date: string; reminded_steps: string[] | null }[]), today);
    if (dueN.length) {
      const { data: admins } = await db.from("profiles").select("id").eq("role", "admin");
      const { data: cust } = await db.from("iptv_customers").select("id, client_user_id").not("client_user_id", "is", null);
      const userOf = new Map((cust ?? []).map((c) => [c.id as string, c.client_user_id as string]));
      const { data: st } = await db.from("app_settings").select("iptv_company").limit(1).maybeSingle();
      const company = typeof st?.iptv_company === "string" && st.iptv_company.trim() ? st.iptv_company.trim() : "";
      for (const step of NOTICE_STEPS) {
        const group = dueN.filter((n) => n.step === step);
        if (!group.length) continue;
        const soonest = [...group].sort((a, b) => a.item.expire_date.localeCompare(b.item.expire_date))[0];
        for (const a of admins ?? []) await sendPush(a.id as string, "iptv", "iptv", { count: group.length, date: soonest.item.expire_date, days: Math.max(0, soonest.days) }, { today });
        for (const n of group) {
          const uid = n.item.customer_id ? userOf.get(n.item.customer_id) : undefined;
          if (uid) await sendPush(uid, "iptvClient", "iptvMine", { item: [n.item.plan, n.item.model].filter(Boolean).join(" · "), by: company, days: Math.max(0, n.days), date: n.item.expire_date }, { today });
        }
      }
      for (const n of dueN) await db.from("iptv_clients").update({ reminded_steps: [...(n.item.reminded_steps ?? []).filter((k) => k.startsWith(`${n.item.expire_date}:`)), noticeKey(n.item.expire_date, n.step)] }).eq("id", n.item.id);
      notices = dueN.length;
    }
    // IPTV payments still pending: one friendly summary to the admins, at most once a week per payment (skipped until the payments table exists)
    let pendingPay = 0;
    const pend = await db.from("iptv_payments").select("id, status, nudged_on").eq("status", "pending").limit(2000);
    if (!pend.error) {
      const ids = pendingToNudge((pend.data ?? []) as { id: string; status: "paid" | "pending"; nudged_on: string | null }[], today);
      if (ids.length) {
        const { data: admins } = await db.from("profiles").select("id").eq("role", "admin");
        for (const a of admins ?? []) await sendPush(a.id as string, "iptvPending", "iptv", { count: ids.length }, { today });
        await db.from("iptv_payments").update({ nudged_on: today }).in("id", ids);
        pendingPay = ids.length;
      }
    }
    // Alerts held in quiet hours go out now, once the quiet time is over
    const held = await flushHeldPushes(new Date(), today);
    // Trips starting in 3 days or tomorrow, flights tomorrow, trips that just ended, documents about to expire
    const travellers = await tripStartingSoon(db, today);
    const flights = await flightsTomorrow(db, today);
    const ended = await tripsEnded(db, today);
    const checklists = await checklistReminders(db, today);
    const entryCards = await entryCardReminders(db, today).catch((e) => { console.error("[cron] entry card reminders", e instanceof Error ? e.message : e); return -1; });
    const documents = await documentsExpiring(db, today);
    // Reminder keys older than half a year are not needed any more
    await db.from("push_sent_log").delete().lt("sent_at", new Date(Date.now() - 180 * 86400_000).toISOString());
    return NextResponse.json({ ok: true, people, clients, notices, pendingPay, travellers, flights, ended, checklists, entryCards, documents, utilities, budgets, recaps, priceDrops, gambling, yearly, payments, held });
  } catch (e) {
    console.error("[cron] reminders", e instanceof Error ? e.message : e);
    await notifyJobFailure(db, "Subscription and IPTV reminders");
    return NextResponse.json({ error: "Job failed" }, { status: 500 });
  }
}
