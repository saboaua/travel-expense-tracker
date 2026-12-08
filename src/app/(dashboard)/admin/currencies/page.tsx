"use client";

import { BackLink } from "@/components/ui/page-header";
import { SetupCard, StatusChip } from "@/components/ui/setup-card";
import { AdminTitle } from "@/components/admin/AdminTitle";
import { Alert } from "@/components/ui/alert";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AccordionGroup, AccordionSection } from "@/components/ui/accordion";
import { ArrowRightLeft, Coins, Plus } from "lucide-react";
import { PAGE_WIDTH } from "@/components/layout/PageShell";
import { getUsdAwgRate, validRate } from "@/lib/usd-rate";

type CurrencyRow = {
  code: string;
  name: string;
  enabled: boolean;
  usd_rate: number | null;
  sort_order: number;
};

export default function AdminCurrenciesPage() {
  const supabase = createClient();
  const [rows, setRows] = useState<CurrencyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [rate, setRate] = useState("");
  const [awgRate, setAwgRate] = useState("1.79");
  const [rateNote, setRateNote] = useState<string | null>(null);

  const load = async () => {
    const { data, error } = await supabase
      .from("currencies")
      .select("code, name, enabled, usd_rate, sort_order")
      .order("sort_order");
    if (error) setError(error.message);
    else setRows(data || []);
    setLoading(false);
  };

  useEffect(() => {
    getUsdAwgRate(supabase).then((r) => setAwgRate(String(r)));
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads once on mount
  }, []);

  const saveRow = async (row: CurrencyRow) => {
    setError(null);
    const { error } = await supabase.from("currencies").upsert({
      code: row.code,
      name: row.name,
      enabled: row.enabled,
      usd_rate: row.usd_rate,
      sort_order: row.sort_order,
    });
    if (error) setError(error.message);
    else await load();
  };

  const saveAwgRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setRateNote(null);
    const n = Number(awgRate.replace(",", "."));
    if (!Number.isFinite(n) || n <= 0 || n >= 1000) return setError("The rate must be a number above 0, for example 1.79.");
    const { error } = await supabase.from("app_settings").update({ usd_awg_rate: validRate(n) }).eq("id", 1);
    if (error) return setError(/column|schema cache/i.test(error.message) ? "Run supabase/migration_credit_card.sql in the Supabase SQL Editor first." : "Could not save the rate. Try again.");
    setRateNote("Rate saved.");
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const { error } = await supabase.from("currencies").insert({
      code: code.toUpperCase().trim(),
      name: name.trim(),
      enabled: true,
      usd_rate: rate ? Number(rate) : null,
      sort_order: (rows.at(-1)?.sort_order || 0) + 1,
    });
    if (error) {
      setError(error.message);
      return;
    }
    setCode("");
    setName("");
    setRate("");
    await load();
  };

  return (
    <div className={`${PAGE_WIDTH.wide} p-4 md:p-8 pb-24 space-y-6`}>
      <BackLink href="/admin/settings">Admin</BackLink>
      <AdminTitle title="Currencies" sub="Turn currencies on or off. Only enabled ones appear when adding a trip or expense." icon={Coins} tone="money" chips={loading ? undefined : <StatusChip soft>{rows.filter((r) => r.enabled).length} of {rows.length} on</StatusChip>} />

      {error && <Alert>{error}</Alert>}

      <SetupCard icon={ArrowRightLeft} title="USD to AWG rate" help="One rate for the card, subscriptions and IPTV">
      <form onSubmit={saveAwgRate} className="space-y-3" data-testid="usd-awg-form">
        <p className="text-sm text-muted-foreground">One rate for the credit card, subscriptions on the card and new IPTV payments. The florin is pegged at 1.79. Rates already saved on past IPTV payments do not change.</p>
        <div className="flex items-end gap-3">
          <label className="flex-1 text-sm font-medium">AWG for 1 USD<Input inputMode="decimal" value={awgRate} onChange={(e) => setAwgRate(e.target.value)} data-testid="usd-awg-input" className="mt-1.5" /></label>
          <Button type="submit" data-testid="usd-awg-save">Save rate</Button>
        </div>
        {rateNote && <p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300" data-testid="usd-awg-note">{rateNote}</p>}
      </form>
      </SetupCard>

      <AccordionGroup className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-3 lg:space-y-0">
      <AccordionSection id="available" title="Available currencies" icon={<Coins />} tone="money" summary={loading ? "Loading…" : `${rows.filter((r) => r.enabled).length} of ${rows.length} turned on`} description="Rate is USD per 1 unit. Leave it empty to use the live market rate.">
        <div className="space-y-3">
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            rows.map((row) => (
              <div key={row.code} className="grid grid-cols-[auto_1fr] sm:grid-cols-[auto_72px_1fr_120px] gap-3 items-center border rounded-xl p-3">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(e) => saveRow({ ...row, enabled: e.target.checked })}
                  className="h-4 w-4"
                />
                <p className="font-medium">{row.code}</p>
                <Input
                  value={row.name}
                  onChange={(e) => setRows(rows.map((r) => r.code === row.code ? { ...r, name: e.target.value } : r))}
                  onBlur={() => saveRow(row)}
                />
                <Input
                  type="number"
                  step="0.000001"
                  placeholder="live rate"
                  value={row.usd_rate ?? ""}
                  onChange={(e) =>
                    setRows(
                      rows.map((r) =>
                        r.code === row.code
                          ? { ...r, usd_rate: e.target.value ? Number(e.target.value) : null }
                          : r
                      )
                    )
                  }
                  onBlur={() => saveRow(rows.find((r) => r.code === row.code) || row)}
                />
              </div>
            ))
          )}
        </div>
      </AccordionSection>

      <AccordionSection id="add" title="Add a currency" icon={<Plus />} tone="money" summary="Code, name and rate">
          <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={3} />
            <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} required className="sm:col-span-2" />
            <Input placeholder="USD rate" type="number" step="0.000001" value={rate} onChange={(e) => setRate(e.target.value)} />
            <Button type="submit" className="sm:col-span-4">Add</Button>
          </form>
        </AccordionSection>
      </AccordionGroup>
    </div>
  );
}
