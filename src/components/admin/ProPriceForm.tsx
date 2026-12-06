"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import { monthsFree, type PaymentSettings } from "@/lib/payments";

/** The Pro price and currency. Bank accounts and Bitcoin stay on the Payments tab; they are sent back unchanged. */
export function ProPriceForm({ onSaved }: { onSaved?: () => void }) {
  const [s, setS] = useState<PaymentSettings | null>(null);
  const [monthly, setMonthly] = useState("");
  const [yearly, setYearly] = useState("");
  const [currency, setCurrency] = useState<"USD" | "AWG">("USD");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/admin/payment-settings").then((r) => r.json()).then((j) => {
      if (j.error) return setError(j.error);
      const x = j.settings as PaymentSettings;
      setS(x); setMonthly(String(x.monthly_price ?? "")); setYearly(String(x.yearly_price ?? "")); setCurrency(x.currency === "AWG" ? "AWG" : "USD");
    }).catch(() => setError("Could not load."));
  }, []);

  const free = monthsFree({ monthly_price: Number(monthly) || 0, yearly_price: Number(yearly) || 0 });
  const save = async () => {
    if (!s) return;
    setSaving(true); setError(null); setNotice(null);
    const res = await fetch("/api/admin/payment-settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ monthly_price: monthly, yearly_price: yearly, currency, instructions: s.instructions, accounts: s.accounts, btc_enabled: s.btc_enabled, btc_quote_minutes: s.btc_quote_minutes, btc_confirmations: s.btc_confirmations }) });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(json.error || "Could not save.");
    setNotice("Saved."); onSaved?.();
  };

  if (!s && !error) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-4" data-testid="pro-price-form">
      {error && <Alert>{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}
      <div className="space-y-1.5"><p className="text-sm font-medium">Currency</p><Tabs label="Currency" semantics="group" fullWidth value={currency} onChange={(v) => setCurrency(v as "USD" | "AWG")} testIdPrefix="price-currency" options={[{ id: "USD", label: "US dollars (USD)" }, { id: "AWG", label: "Florins (AWG)" }]} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><label htmlFor="price-monthly" className="text-sm font-medium">Monthly ({currency})</label><Input id="price-monthly" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></div>
        <div className="space-y-1.5"><label htmlFor="price-yearly" className="text-sm font-medium">Yearly ({currency})</label><Input id="price-yearly" inputMode="decimal" value={yearly} onChange={(e) => setYearly(e.target.value)} /></div>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{free > 0 ? `Yearly is ${free} ${free === 1 ? "month" : "months"} free compared with paying monthly. ` : ""}A price of 0 is not offered. Changing the currency does not convert the prices.</p>
      <Button onClick={save} disabled={saving} className="min-h-12 w-full" data-testid="price-save"><Check className="h-4 w-4" aria-hidden="true" />{saving ? "Saving…" : "Save prices"}</Button>
    </div>
  );
}
