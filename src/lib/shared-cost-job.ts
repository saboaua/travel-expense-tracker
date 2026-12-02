import type { SupabaseClient } from "@supabase/supabase-js";
import { sendPush, pushName } from "@/lib/push";
import { followUpDue, isFollowUp, ledgerMonths, monthName, reminderText, type FollowUp, type Ledger, type LedgerMonth } from "@/lib/personal/shared-costs";
import { formatCurrency } from "@/lib/utils";
import { shiftMonth } from "@/lib/personal/utilities";

type Db = Pick<SupabaseClient, "from" | "rpc">;
const EPS = 0.005;

/** The ledger of one household, read with the service role (the screen reads the same thing through household_ledger()). */
export async function ledgerFor(db: Db, householdId: string, today: string, months = 4): Promise<Ledger> {
  const first = `${today.slice(0, 7)}-01`;
  const nets: Ledger["nets"] = [];
  for (let i = 0; i < months; i++) {
    const m = shiftMonth(first, -i);
    const r = await db.rpc("household_cost_nets", { p_household: householdId, p_month: m });
    for (const x of (r.data ?? []) as { user_id: string; currency: string; net: number }[]) nets.push({ month: m, user_id: x.user_id, currency: x.currency, net: Number(x.net) });
  }
  const pay = await db.from("household_payments").select("id, month, currency, from_user, to_user, amount, paid_on, note").eq("household_id", householdId).is("voided_at", null).limit(2000);
  const sent = await db.from("household_sent").select("month, currency, user_id").eq("household_id", householdId).limit(2000);
  const set = await db.from("household_settlements").select("month").eq("household_id", householdId).limit(500);
  return {
    household_id: householdId, nets,
    payments: ((pay.data ?? []) as Ledger["payments"]).map((p) => ({ ...p, amount: Number(p.amount) })),
    sent: (sent.data ?? []) as Ledger["sent"],
    settled: ((set.data ?? []) as { month: string }[]).map((s) => s.month),
  };
}

/**
 * Daily: for every closed month with a share still to be sent, each person who has one gets a reminder in their Reminders list (once) and
 * friendly follow-ups on the cadence they chose; when the month is received the reminder is checked off. Returns how many people were notified.
 */
export async function sharedCostJob(db: Db, today: string, onlyHousehold?: string): Promise<number> {
  const hh = onlyHousehold
    ? [{ id: onlyHousehold }]
    : (((await db.from("households").select("id").limit(5000)).data ?? []) as { id: string }[]);
  let notified = 0;
  for (const h of hh) {
    const members = ((await db.from("household_members").select("user_id").eq("household_id", h.id)).data ?? []) as { user_id: string }[];
    if (members.length < 2) continue;
    const active = await db.rpc("hh_active", { p_household: h.id });
    if (active.error === null && active.data === false) continue;
    const months = ledgerMonths(await ledgerFor(db, h.id, today), today).filter((m) => m.status !== "in_progress");
    const rows = ((await db.from("household_cost_reminders").select("month, currency, user_id, reminder_id, last_nudged").eq("household_id", h.id)).data ?? []) as { month: string; currency: string; user_id: string; reminder_id: string | null; last_nudged: string | null }[];
    const prefs = new Map(((await db.from("household_cost_prefs").select("user_id, add_to_reminders, follow_up").in("user_id", members.map((m) => m.user_id))).data ?? []).map((p: { user_id: string; add_to_reminders: boolean; follow_up: string }) => [p.user_id, p]));
    const creditor = (m: LedgerMonth) => Object.entries(m.remaining).filter(([, v]) => v > EPS).sort((a, b) => b[1] - a[1])[0]?.[0];

    // received months: check off the reminders that were made for them
    for (const r of rows) {
      const m = months.find((x) => x.month === r.month && x.currency === r.currency);
      const mine = m?.remaining[r.user_id] ?? 0;
      if (r.reminder_id && m && mine > -EPS) await db.from("reminders").update({ done_at: new Date().toISOString() }).eq("id", r.reminder_id).is("done_at", null);
    }

    for (const m of months) {
      if (m.status === "received") continue;
      const toName = await pushName(creditor(m));
      for (const [user, rem] of Object.entries(m.remaining)) {
        if (rem > -EPS) continue;
        const pref = prefs.get(user) as { add_to_reminders: boolean; follow_up: string } | undefined;
        const addReminder = pref?.add_to_reminders !== false;
        const cadence: FollowUp = isFollowUp(pref?.follow_up) ? (pref!.follow_up as FollowUp) : "weekly";
        const rec = rows.find((r) => r.month === m.month && r.currency === m.currency && r.user_id === user);
        const amount = formatCurrency(-rem, m.currency);
        if (!rec) {
          let reminderId: string | null = null;
          if (addReminder) {
            const t = reminderText(m.month, amount, toName || "your partner");
            const ins = await db.from("reminders").insert({ user_id: user, title: t.title, notes: t.notes, due_at: `${today}T13:00:00Z`, repeat: "none", alert: "at", color: "teal", icon: "home", tz: "America/Aruba" }).select("id").single();
            reminderId = (ins.data as { id: string } | null)?.id ?? null;
          } else {
            notified += await sendPush(user, "sharedCost", "reminders", { sharedCost: { type: "ready", month: m.month, name: toName } }, { today });
          }
          await db.from("household_cost_reminders").upsert({ household_id: h.id, month: m.month, currency: m.currency, user_id: user, reminder_id: reminderId, last_nudged: today });
        } else if (followUpDue(rec.last_nudged, today, cadence)) {
          notified += await sendPush(user, "sharedCost", "reminders", { sharedCost: { type: "nudge", month: m.month, name: toName } }, { today });
          await db.from("household_cost_reminders").update({ last_nudged: today }).eq("household_id", h.id).eq("month", m.month).eq("currency", m.currency).eq("user_id", user);
        }
      }
    }
  }
  return notified;
}

export { monthName };
