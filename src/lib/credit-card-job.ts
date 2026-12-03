import type { SupabaseClient } from "@supabase/supabase-js";
import { autoPaymentDue, isCardCurrency, type CardSettings } from "@/lib/personal/credit-card";

type Db = Pick<SupabaseClient, "from">;

/** Daily: the bank payment someone set up is recorded on its day, once a month. Returns how many were recorded. */
export async function recordAutoCardPayments(db: Db, today: string): Promise<number> {
  const set = await db.from("credit_card_settings").select("user_id, auto_amount, auto_currency, auto_day").not("auto_day", "is", null).limit(5000);
  if (set.error) return 0; // the card tables do not exist yet
  const month = today.slice(0, 7);
  let n = 0;
  for (const s of (set.data ?? []) as (Pick<CardSettings, "auto_amount" | "auto_currency" | "auto_day"> & { user_id: string })[]) {
    if (!isCardCurrency(s.auto_currency)) continue;
    const done = await db.from("credit_card_payments").select("id").eq("user_id", s.user_id).eq("auto_month", month).eq("source", "auto").limit(1);
    if (!autoPaymentDue({ auto_amount: Number(s.auto_amount), auto_currency: s.auto_currency, auto_day: Number(s.auto_day) }, (done.data ?? []).length > 0, today)) continue;
    const last = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
    const on = `${month}-${String(Math.min(Number(s.auto_day), last)).padStart(2, "0")}`;
    const ins = await db.from("credit_card_payments").insert({ user_id: s.user_id, paid_on: on, amount: Number(s.auto_amount), currency: s.auto_currency, source: "auto", auto_month: month, note: "Bank paid automatically" });
    if (!ins.error) n++;
  }
  return n;
}
