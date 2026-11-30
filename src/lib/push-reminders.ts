/** The daily phone reminders that need looking things up. Each returns how many people were alerted. Server only. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { claimOnce, sendPush } from "@/lib/push";
import { clockText } from "@/lib/push-text";
import { documentTier, type ReminderDoc } from "@/lib/telegram-reminders";
import { kindLabel } from "@/lib/documents";
import { isLocked } from "@/lib/limits-server";
import { addDaysISO } from "@/lib/utils";
import { REMINDER_DAYS, reminderDue } from "@/lib/trip-checklist";
import { entryReminderDue, isConfirmationPaper, reminderDaysWindow } from "@/lib/entry-card";
import { alertState, budgetView, pickBudget, readBudget, spentByArea, spentByTypeId } from "@/lib/personal/budget";
import { fetchMonthInputs, fetchPeriodRule } from "@/lib/personal/budget-data";
import { isLastDayOfPeriod, periodFor } from "@/lib/personal/budget-period";
import { fetchRecapState } from "@/lib/personal/recap-data";
import { monthName, recapMonth } from "@/lib/personal/recap";
import { gamblingState, KIND_LABEL, costName, paymentFallsOn, readCost, yearlyAlert, readEntry, type FixedCost } from "@/lib/personal/fixed-costs";
import { convert, round2 } from "@/lib/personal/money";
import { FIXED_COST_COLS } from "@/lib/columns";
import { kindLabel as utilityLabel, missingKinds, monthStart } from "@/lib/personal/utilities";

const missing = (m: string) => /does not exist|schema cache/i.test(m);
const daysTo = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

type FlightRow = { id: string; trip_id: string; user_id: string; flight_number: string; dep_iata: string | null; arr_iata: string | null; dep_local: string | null; dep_est_local: string | null; flight_date: string; status: string };
const FLIGHT_SELECT = "id, trip_id, user_id, flight_number, dep_iata, arr_iata, dep_local, dep_est_local, flight_date, status";
const flightFacts = (f: FlightRow) => ({ number: f.flight_number, from: f.dep_iata, to: f.arr_iata, time: clockText(f.dep_est_local ?? f.dep_local) || null });

/** 3 days and 1 day before a trip starts: names the trip, the date and the flight that day. One alert per person (their soonest trip). */
export async function tripStartingSoon(db: SupabaseClient, today: string): Promise<number> {
  const trips = await db.from("trips").select("id, user_id, name, start_date").eq("status", "active").in("start_date", [addDaysISO(today, 1), addDaysISO(today, 3)]).order("start_date").limit(5000);
  if (trips.error) throw new Error(trips.error.message);
  const rows = (trips.data ?? []) as { id: string; user_id: string; name: string; start_date: string }[];
  if (!rows.length) return 0;
  const fl = await db.from("trip_flights").select(FLIGHT_SELECT).in("trip_id", rows.map((t) => t.id)).neq("status", "cancelled").order("dep_local");
  const flights = fl.error ? [] : ((fl.data ?? []) as FlightRow[]);
  const done = new Set<string>();
  let n = 0;
  for (const t of rows) {
    if (done.has(t.user_id)) continue;
    done.add(t.user_id);
    const f = flights.find((x) => x.trip_id === t.id && x.flight_date === t.start_date);
    await sendPush(t.user_id, "trip", "trips", { trip: t.name, days: daysTo(today, t.start_date), date: t.start_date, flight: f ? flightFacts(f) : undefined }, { today });
    n++;
  }
  return n;
}

/** The day before a flight, once per flight. */
export async function flightsTomorrow(db: SupabaseClient, today: string): Promise<number> {
  const r = await db.from("trip_flights").select(FLIGHT_SELECT).eq("flight_date", addDaysISO(today, 1)).neq("status", "cancelled").limit(2000);
  if (r.error) { if (missing(r.error.message)) return 0; throw new Error(r.error.message); }
  let n = 0;
  for (const f of (r.data ?? []) as FlightRow[]) {
    if (!(await claimOnce(f.user_id, `flight-tomorrow:${f.id}`))) continue;
    n += await sendPush(f.user_id, "flightTomorrow", "flightTomorrow", { flight: flightFacts(f) }, { today });
  }
  return n;
}

/** 2 days and 1 day before a trip starts, while things on its checklist are not ticked. Only says how many are left, never what they are. One alert per person a day. */
export async function checklistReminders(db: SupabaseClient, today: string): Promise<number> {
  const trips = await db.from("trips").select("id, user_id, name, start_date").eq("status", "active").in("start_date", REMINDER_DAYS.map((d) => addDaysISO(today, d))).order("start_date").limit(5000);
  if (trips.error) throw new Error(trips.error.message);
  const rows = (trips.data ?? []) as { id: string; user_id: string; name: string; start_date: string }[];
  if (!rows.length) return 0;
  const items = await db.from("trip_checklist_items").select("trip_id, user_id, done").in("trip_id", rows.map((t) => t.id)).eq("done", false).limit(20000);
  if (items.error) { if (missing(items.error.message)) return 0; throw new Error(items.error.message); }
  const left = new Map<string, number>();
  for (const i of (items.data ?? []) as { trip_id: string; user_id: string }[]) left.set(i.trip_id, (left.get(i.trip_id) ?? 0) + 1);
  const done = new Set<string>();
  let n = 0;
  for (const t of rows) {
    const days = reminderDue(t.start_date, today, left.get(t.id) ?? 0);
    if (days == null || done.has(t.user_id)) continue;
    if (!(await claimOnce(t.user_id, `checklist:${t.id}:${days}`))) continue;
    done.add(t.user_id);
    n += await sendPush(t.user_id, "checklist", "checklist", { trip: t.name, count: left.get(t.id), days, date: t.start_date }, { today });
  }
  return n;
}

/** 5 days and 2 days before a flight home to Aruba, while the re-entry card is not marked done (or its confirmation kept in the trip papers). Names the trip, never a detail. */
export async function entryCardReminders(db: SupabaseClient, today: string): Promise<number> {
  const fl = await db.from("trip_flights").select("trip_id, user_id, flight_date, arr_iata").eq("arr_iata", "AUA").neq("status", "cancelled").in("flight_date", reminderDaysWindow(today)).limit(5000);
  if (fl.error) { if (missing(fl.error.message)) return 0; throw new Error(fl.error.message); }
  const rows = (fl.data ?? []) as { trip_id: string; user_id: string; flight_date: string }[];
  if (!rows.length) return 0;
  const ids = [...new Set(rows.map((r) => r.trip_id))];
  const [done, papers, trips] = await Promise.all([
    db.from("trip_entry_cards").select("trip_id").in("trip_id", ids),
    db.from("trip_papers").select("trip_id, title").in("trip_id", ids),
    db.from("trips").select("id, name, status").in("id", ids),
  ]);
  if (done.error) { if (missing(done.error.message)) return 0; throw new Error(done.error.message); }
  const doneIds = new Set((done.data ?? []).map((r) => (r as { trip_id: string }).trip_id));
  for (const p of (papers.data ?? []) as { trip_id: string; title: string }[]) if (isConfirmationPaper(p.title ?? "")) doneIds.add(p.trip_id);
  const info = new Map(((trips.data ?? []) as { id: string; name: string; status: string }[]).map((t) => [t.id, t]));
  let n = 0;
  for (const r of rows) {
    const t = info.get(r.trip_id);
    if (!t || t.status === "completed") continue;
    const days = entryReminderDue(r.flight_date, today, doneIds.has(r.trip_id));
    if (days == null) continue;
    if (!(await claimOnce(r.user_id, `entry-card:${r.trip_id}:${days}`))) continue;
    n += await sendPush(r.user_id, "entryCard", "entryCard", { trip: t.name, days, date: r.flight_date }, { today });
  }
  return n;
}

/** The day after a trip ends (or up to two days later if a run was missed), once per trip. */
export async function tripsEnded(db: SupabaseClient, today: string): Promise<number> {
  const r = await db.from("trips").select("id, user_id, name, end_date").eq("status", "active").gte("end_date", addDaysISO(today, -2)).lt("end_date", today).limit(2000);
  if (r.error) throw new Error(r.error.message);
  let n = 0;
  for (const t of (r.data ?? []) as { id: string; user_id: string; name: string }[]) {
    if (!(await claimOnce(t.user_id, `after-trip:${t.id}`))) continue;
    n += await sendPush(t.user_id, "afterTrip", "afterTrip", { trip: t.name }, { today });
  }
  return n;
}

/** Passport, visa and ID: each step (soon, urgent, expired) is sent once per expiry date. Names the kind of document, never its number. */
export async function documentsExpiring(db: SupabaseClient, today: string): Promise<number> {
  const r = await db.from("travel_documents").select("id, user_id, kind, title, expiry_date").not("expiry_date", "is", null).limit(5000);
  if (r.error) { if (missing(r.error.message)) return 0; throw new Error(r.error.message); }
  let n = 0;
  const lockedFor = new Map<string, boolean>();
  for (const d of (r.data ?? []) as ReminderDoc[]) {
    const step = documentTier(d, today);
    if (!step) continue;
    // Expiry reminders are a Pro feature once the limits have started
    if (!lockedFor.has(d.user_id)) lockedFor.set(d.user_id, await isLocked(db, d.user_id, "doc_reminders", today).catch(() => false));
    if (lockedFor.get(d.user_id)) continue;
    if (!(await claimOnce(d.user_id, `doc:${d.id}:${d.expiry_date}:${step.tier}`))) continue;
    n += await sendPush(d.user_id, "document", "documents", { label: kindLabel(d.kind), days: step.days, date: d.expiry_date }, { today });
  }
  return n;
}

/** On the day of the month each person chose: lists the utilities they usually pay that have no bill yet this month. Once per person per month. */
export async function utilityReminders(db: SupabaseClient, today: string): Promise<number> {
  const day = Number(today.slice(8, 10));
  // the chosen day, and the day before it, so one failed run does not lose the month's reminder (claimOnce stops a second one)
  const prefs = await db.from("utility_prefs").select("user_id").in("remind_day", day > 1 ? [day, day - 1] : [day]).limit(5000);
  if (prefs.error) { if (missing(prefs.error.message)) return 0; throw new Error(prefs.error.message); }
  const month = monthStart(today);
  let n = 0;
  for (const p of (prefs.data ?? []) as { user_id: string }[]) {
    try {
      const bills = await db.from("utility_bills").select("kind, paid_on").eq("user_id", p.user_id).order("bill_month", { ascending: false }).limit(2000);
      if (bills.error) { if (missing(bills.error.message)) return n; throw new Error(bills.error.message); }
      const kinds = missingKinds((bills.data ?? []) as { kind: string; paid_on: string | null }[], month);
      if (!kinds.length) continue;
      if (!(await claimOnce(p.user_id, `utility:${month}`))) continue;
      n += await sendPush(p.user_id, "utility", "reminders", { item: kinds.map(utilityLabel).join(", ") }, { today });
    } catch (e) { console.error("[cron] utility reminder for one person failed", e instanceof Error ? e.message : e); } // the others still get theirs
  }
  return n;
}

/**
 * Once a period at 80% of the budget, when it is all used, and once more if it goes over, for people who turned the alert on; and the
 * day before a new payday period starts. The words never carry an amount.
 */
export async function budgetAlerts(db: SupabaseClient, today: string): Promise<number> {
  // Everyone with an alert on somewhere, then ALL of their budgets: the one that counts this month may be a month-only budget with the alert off
  const alerted = await db.from("personal_budgets").select("user_id").eq("alert_at_80", true).limit(5000);
  if (alerted.error) { if (missing(alerted.error.message)) return 0; throw new Error(alerted.error.message); }
  const ids = [...new Set(((alerted.data ?? []) as { user_id: string }[]).map((r) => r.user_id))];
  const byUser = new Map<string, ReturnType<typeof readBudget>[]>();
  for (let i = 0; i < ids.length; i += 200) {
    const res = await db.from("personal_budgets").select("user_id, month, amount, currency, limits, alert_at_80").in("user_id", ids.slice(i, i + 200)).limit(5000);
    if (res.error) throw new Error(res.error.message);
    for (const r of (res.data ?? []) as (Parameters<typeof readBudget>[0] & { user_id: string })[]) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), readBudget(r)]);
  }
  let n = 0;
  for (const [userId, rows] of byUser) {
    try {
      const { rule } = await fetchPeriodRule(db, userId);
      const period = periodFor(rule, today);
      const setting = pickBudget(rows, period.month);
      if (!setting || !setting.alert_at_80) continue;
      const inputsNow = await fetchMonthInputs(db, period.month, userId, rule.mode === "payday" ? period : undefined);
      const view = budgetView(setting, spentByArea(inputsNow, setting.currency), today, 0, spentByTypeId(inputsNow, setting.currency), { period });
      const state = alertState(view.spent, view.budget);
      if (state !== "ok" && (await claimOnce(userId, `budget:${period.month}:${state}`))) n += await sendPush(userId, "budget", "budget", { item: state }, { today });
      // the day before the next payday period starts (the last day of this one)
      if (rule.mode === "payday" && isLastDayOfPeriod(period, today) && (await claimOnce(userId, `budget:${period.month}:newperiod`))) n += await sendPush(userId, "budget", "budget", { item: "newperiod" }, { today });
    } catch (e) { console.error("[cron] budget alert for one person failed", e instanceof Error ? e.message : e); }
  }
  return n;
}

/**
 * On the 1st (and the 2nd, in case the first run failed): one message per person about the month that just ended. It only says
 * whether they finished under or over budget, never an amount; the amounts are in the app. Only people who can be reached
 * (a phone with alerts on, or Telegram linked) are looked at, so nobody's month is added up for nothing.
 */
export async function monthlyRecaps(db: SupabaseClient, today: string): Promise<number> {
  if (Number(today.slice(8, 10)) > 2) return 0;
  const month = recapMonth(today);
  const [phones, telegram] = await Promise.all([
    db.from("push_subscriptions").select("user_id").limit(5000),
    db.from("profiles").select("id").not("telegram_id", "is", null).limit(5000),
  ]);
  if (phones.error && !missing(phones.error.message)) throw new Error(phones.error.message);
  const ids = new Set<string>([
    ...((phones.error ? [] : phones.data ?? []) as { user_id: string }[]).map((r) => r.user_id),
    ...((telegram.error ? [] : telegram.data ?? []) as { id: string }[]).map((r) => r.id),
  ]);
  let n = 0;
  for (const id of ids) {
    try {
      const r = await fetchRecapState(db, id, month);
      if (!r) continue;
      if (!(await claimOnce(id, `recap:${month}`))) continue;
      n += await sendPush(id, "recap", "recap", { item: r.state, label: monthName(month) }, { today });
    } catch (e) { console.error("[cron] monthly recap for one person failed", e instanceof Error ? e.message : e); } // the others still get theirs
  }
  return n;
}

const readCosts = (rows: unknown) => ((rows ?? []) as Record<string, unknown>[]).flatMap((r) => { const c = readCost(r); return c ? [{ ...c, user_id: String(r.user_id) }] : []; });

/** Everyone's active fixed costs, or nothing when the table is not there yet. */
async function allFixedCosts(db: SupabaseClient): Promise<(FixedCost & { user_id: string })[]> {
  const r = await db.from("fixed_costs").select(`user_id, ${FIXED_COST_COLS}`).eq("active", true).limit(10000);
  if (r.error) { if (missing(r.error.message)) return []; throw new Error(r.error.message); }
  return readCosts(r.data);
}

/** Gambling: once a month at 80% of the limit and once more when it is passed. The words never carry an amount. */
export async function gamblingAlerts(db: SupabaseClient, today: string): Promise<number> {
  const month = monthStart(today);
  let n = 0;
  for (const c of (await allFixedCosts(db)).filter((x) => x.kind === "gambling" && x.amount > 0)) {
    try {
      const e = await db.from("fixed_entries").select("kind, on_date, amount, currency").eq("user_id", c.user_id).eq("kind", "gambling").gte("on_date", month).lte("on_date", today).limit(2000);
      if (e.error) continue;
      const spent = round2(((e.data ?? []) as Record<string, unknown>[]).flatMap((r) => { const x = readEntry(r); return x ? [x] : []; }).reduce((t, x) => t + (convert(x.amount, x.currency, c.currency) ?? 0), 0));
      const state = gamblingState(spent, c.amount);
      if (state !== "near" && state !== "over") continue;
      if (!(await claimOnce(c.user_id, `gambling:${month}:${state}`))) continue;
      n += await sendPush(c.user_id, "gambling", "gambling", { item: state }, { today });
    } catch (err) { console.error("[cron] gambling alert for one person failed", err instanceof Error ? err.message : err); }
  }
  return n;
}

/** Yearly bills (car insurance, license plate): one alert about 30 days before and one about 7 days before. Names the bill, never the amount. */
export async function yearlyBillAlerts(db: SupabaseClient, today: string): Promise<number> {
  let n = 0;
  for (const c of await allFixedCosts(db)) {
    const y = yearlyAlert(c, today);
    if (!y) continue;
    if (!(await claimOnce(c.user_id, `fixedYearly:${c.kind}:${y.date}:${y.step}`))) continue;
    n += await sendPush(c.user_id, "fixedYearly", "yearlyBills", { item: costName(c), days: y.days, date: y.date }, { today });
  }
  return n;
}

/** The day before a monthly payment (mortgage, loan, insurance, card). One alert per person, even when several fall on the same day. */
export async function paymentDayAlerts(db: SupabaseClient, today: string): Promise<number> {
  const tomorrow = addDaysISO(today, 1);
  const by = new Map<string, FixedCost[]>();
  for (const c of await allFixedCosts(db)) {
    if (!paymentFallsOn(c, tomorrow)) continue;
    by.set(c.user_id, [...(by.get(c.user_id) ?? []), c]);
  }
  let n = 0;
  for (const [userId, list] of by) {
    if (!(await claimOnce(userId, `fixedMonthly:${tomorrow}`))) continue;
    n += await sendPush(userId, "fixedMonthly", "paymentDay", { item: KIND_LABEL[list[0].kind], count: list.length, date: tomorrow }, { today });
  }
  return n;
}
