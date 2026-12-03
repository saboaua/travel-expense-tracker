"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { SUBSCRIPTION_COLS, SUBSCRIPTION_COLS_PAY, isMissingColumn } from "@/lib/columns";
import { chargesInMonth, type Sub } from "@/lib/subscriptions";
import * as subs from "@/lib/subscriptions";
import { getUsdAwgRate } from "@/lib/usd-rate";
import { cardView, isCardCurrency, trackingStart, type CardCharge, type CardPayment, type CardSettings, type CardView } from "@/lib/personal/credit-card";
import { monthStart, shiftMonth } from "@/lib/personal/utilities";
import { todayISO } from "@/lib/utils";

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
/** An entry in a currency other than AWG or USD comes with its USD amount; without it, it cannot go on the card total. */
const asCharge = (c: Omit<CardCharge, "amount" | "currency">, amount: number, currency: string, usd?: unknown): CardCharge | null => {
  if (isCardCurrency(currency)) return amount > 0 ? { ...c, amount, currency } : null;
  const u = num(usd);
  return u > 0 ? { ...c, amount: u, currency: "USD" } : null;
};

export type CardState = {
  loading: boolean; setup: boolean; rate: number; settings: CardSettings;
  charges: CardCharge[]; payments: CardPayment[]; view: CardView; today: string; reload: () => Promise<void>;
};
export const BLANK_SETTINGS: CardSettings = { tracking_from: null, include_iptv: true, auto_amount: null, auto_currency: null, auto_day: null };

/** Everything the credit card card and page show: purchases, receipts and subscriptions paid by credit card, IPTV provider fees, and the payments to the card. */
export function useCreditCard(): CardState {
  const today = useMemo(() => todayISO(), []);
  const [loading, setLoading] = useState(true);
  const [setup, setSetup] = useState(false);
  const [rate, setRate] = useState(1.79);
  const [settings, setSettings] = useState<CardSettings>(BLANK_SETTINGS);
  const [charges, setCharges] = useState<CardCharge[]>([]);
  const [payments, setPayments] = useState<CardPayment[]>([]);

  const reload = useCallback(async () => {
    try {
      const supabase = createClient();
      const [r, st] = await Promise.all([getUsdAwgRate(supabase), supabase.from("credit_card_settings").select("tracking_from, include_iptv, auto_amount, auto_currency, auto_day").maybeSingle()]);
      setRate(r);
      setSetup(!!st.error);
      const s: CardSettings = st.data ? { tracking_from: st.data.tracking_from as string, include_iptv: st.data.include_iptv !== false, auto_amount: st.data.auto_amount == null ? null : num(st.data.auto_amount), auto_currency: isCardCurrency(st.data.auto_currency) ? st.data.auto_currency : null, auto_day: st.data.auto_day == null ? null : num(st.data.auto_day) } : BLANK_SETTINGS;
      setSettings(s);
      const from = trackingStart(s.tracking_from, today);
      const [pay, exp, rec, sub, iptv] = await Promise.all([
        supabase.from("credit_card_payments").select("id, paid_on, amount, currency, note, source").gte("paid_on", from).order("paid_on", { ascending: false }).limit(1000),
        supabase.from("personal_expenses").select("id, merchant, amount, currency, amount_usd, expense_date").eq("paid_with", "credit").gte("expense_date", from).limit(3000),
        supabase.from("grocery_receipts").select("id, store, total, currency, purchase_date, prices_only").eq("paid_with", "credit").gte("purchase_date", from).limit(3000),
        supabase.from("subscriptions").select(SUBSCRIPTION_COLS_PAY).eq("status", "active").limit(300),
        s.include_iptv ? supabase.from("iptv_payments").select("id, period_start, fee_usd").gte("period_start", from).not("fee_usd", "is", null).limit(2000) : Promise.resolve({ data: [], error: null }),
      ]);
      let subRows = sub;
      if (sub.error && isMissingColumn(sub.error)) subRows = (await supabase.from("subscriptions").select(SUBSCRIPTION_COLS).eq("status", "active").limit(300)) as unknown as typeof sub;
      const out: CardCharge[] = [];
      for (const e of (exp.error ? [] : exp.data ?? []) as Record<string, unknown>[]) { const c = asCharge({ id: `e${e.id}`, kind: "purchase", label: String(e.merchant ?? "Purchase"), date: String(e.expense_date) }, num(e.amount), String(e.currency), e.amount_usd); if (c) out.push(c); }
      for (const g of (rec.error ? [] : rec.data ?? []) as Record<string, unknown>[]) { if (g.prices_only) continue; const c = asCharge({ id: `g${g.id}`, kind: "grocery", label: String(g.store ?? "Groceries"), date: String(g.purchase_date) }, num(g.total), String(g.currency)); if (c) out.push(c); }
      const list = (subRows.error ? [] : (subRows.data ?? []) as unknown as Sub[]).map((x) => ({ ...x, price: num(x.price), split_count: num(x.split_count) || 1 }));
      for (let m = monthStart(from); m <= monthStart(today); m = shiftMonth(m, 1)) {
        for (const x of list) {
          if (subs.subPaid(x) !== "credit") continue;
          for (const d of chargesInMonth(x, m.slice(0, 7))) { const c = asCharge({ id: `s${x.id}${d}`, kind: "subscription", label: x.name, date: d }, Math.round(subs.myShare(x) * 100) / 100, x.currency); if (c && d <= today) out.push(c); }
        }
      }
      for (const p of (iptv.error ? [] : iptv.data ?? []) as Record<string, unknown>[]) { const c = asCharge({ id: `i${p.id}`, kind: "iptv", label: "IPTV provider fee", date: String(p.period_start) }, num(p.fee_usd), "USD"); if (c && c.date <= today) out.push(c); }
      setCharges(out);
      setPayments(((pay.error ? [] : pay.data ?? []) as Record<string, unknown>[]).filter((p) => isCardCurrency(p.currency)).map((p) => ({ id: String(p.id), paid_on: String(p.paid_on), amount: num(p.amount), currency: p.currency as "AWG" | "USD", note: (p.note as string) ?? null, source: p.source === "auto" ? "auto" : "manual" })));
    } catch { /* offline: the card stays as it was */ }
    setLoading(false);
  }, [today]);
  useEffect(() => { void reload(); }, [reload]);

  const view = useMemo(() => cardView(charges, payments, trackingStart(settings.tracking_from, today), today, rate), [charges, payments, settings.tracking_from, today, rate]);
  return { loading, setup, rate, settings, charges, payments, view, today, reload };
}
