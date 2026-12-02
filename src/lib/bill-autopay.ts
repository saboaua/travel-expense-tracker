import type { SupabaseClient } from "@supabase/supabase-js";
import { autoPayDate, type BillRow } from "@/lib/personal/utilities";

type Db = Pick<SupabaseClient, "from">;

/** The day of the month you saved for this kind of bill ("every month"), or null. Missing table = null. */
export async function savedAutoPayDay(db: Db, userId: string, kind: string): Promise<number | null> {
  const { data, error } = await db.from("utility_autopay").select("day").eq("user_id", userId).eq("kind", kind).maybeSingle();
  if (error || !data) return null;
  const d = Number((data as { day: number }).day);
  return d >= 1 && d <= 31 ? d : null;
}

/** The date a new bill will be paid by the bank, from the saved day; null when none is saved. */
export function scheduleForNewBill(day: number | null, bill: { due_date?: string | null; bill_month: string }, today: string): string | null {
  if (!day) return null;
  const from = bill.due_date && bill.due_date > today ? bill.due_date : today;
  return autoPayDate(from, day);
}

/** Daily: every scheduled bill whose day has come is marked paid on that day. Returns how many. */
export async function payScheduledBills(db: Db, today: string): Promise<number> {
  const { data, error } = await db.from("utility_bills").select("id, auto_pay_on, amount").is("paid_on", null).not("auto_pay_on", "is", null).lte("auto_pay_on", today).limit(2000);
  if (error) return 0; // the column does not exist yet
  let n = 0;
  for (const r of (data ?? []) as Pick<BillRow, "id" | "auto_pay_on" | "amount">[]) {
    if (!(Number(r.amount) > 0)) continue;
    const u = await db.from("utility_bills").update({ paid_on: r.auto_pay_on }).eq("id", r.id).is("paid_on", null);
    if (!u.error) n++;
  }
  return n;
}
