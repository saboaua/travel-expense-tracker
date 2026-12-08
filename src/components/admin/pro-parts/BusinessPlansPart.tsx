"use client";

import { useCallback, useEffect, useState } from "react";
import { Briefcase, Pencil, Plus, Trash2 } from "lucide-react";
import { ProSubHeader } from "@/components/admin/ProSubHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { HeaderChip, SetupCard } from "@/components/ui/setup-card";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { Switch } from "@/components/ui/switch";
import { IconTile } from "@/components/ui/icon-tile";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/leave/parts";
import { businessesText, placesText, planPeriods, type BusinessPlan } from "@/lib/leave/business-plans";
import { EMPTY_SETTINGS } from "@/lib/payments";

type Row = BusinessPlan & { owners: number };
type Form = { id: string | null; name: string; businesses: string; seats: string; monthly_price: string; yearly_price: string; active: boolean };
const BLANK: Form = { id: null, name: "", businesses: "3", seats: "15", monthly_price: "", yearly_price: "", active: true };

export function BusinessPlansPart() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [currency, setCurrency] = useState(EMPTY_SETTINGS.currency);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  const load = useCallback(async () => {
    const [plans, settings] = await Promise.all([fetch("/api/admin/business-plans").then((r) => r.json()).catch(() => ({})), fetch("/api/admin/payment-settings").then((r) => r.json()).catch(() => ({}))]);
    if (plans.error) setError(plans.error);
    setRows(Array.isArray(plans.plans) ? plans.plans.map((p: Row) => ({ ...p, monthly_price: Number(p.monthly_price), yearly_price: Number(p.yearly_price) })) : []);
    if (settings?.settings?.currency) setCurrency(settings.settings.currency);
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setError(null); setNotice(null);
    const res = await fetch("/api/admin/business-plans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(json.error || "Could not save.");
    setNotice(done); setForm(null); load();
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    save({ id: form.id, name: form.name, businesses: form.businesses, seats: form.seats.trim() === "" ? null : form.seats, monthly_price: form.monthly_price || 0, yearly_price: form.yearly_price || 0, active: form.active }, form.id ? "Plan saved." : "Plan added. People can buy it now.");
  };
  const remove = async (p: Row) => {
    if (!(await confirm({ title: `Delete ${p.name}?`, message: p.owners ? `${p.owners} owner${p.owners === 1 ? " has" : "s have"} it now. They keep what they paid for until it ends.` : "Nobody has bought it.", confirmLabel: "Delete plan", destructive: true }))) return;
    const res = await fetch(`/api/admin/business-plans?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setError(json.error || "Could not delete.");
    setNotice("Plan deleted."); load();
  };
  const edit = (p: Row) => setForm({ id: p.id, name: p.name, businesses: String(p.businesses), seats: p.seats == null ? "" : String(p.seats), monthly_price: p.monthly_price ? String(p.monthly_price) : "", yearly_price: p.yearly_price ? String(p.yearly_price) : "", active: p.active });
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  return (
    <div className="space-y-5 p-4 md:p-8">
      <ProSubHeader active="business" title="Business Pro plans" description="What owners can buy to run more than one business and add more people" />
      <p className="rounded-xl bg-muted px-4 py-3 text-sm leading-relaxed">The free plan is one business. A plan is bought by the owner and covers every business they own, up to its limit. It includes every business feature. People pay with the bank accounts and Bitcoin set under Pro prices and payments, in {currency}.</p>
      {error && <Alert>{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}
      {rows === null ? <p className="text-sm text-muted-foreground">Loading…</p> : (
        <>
          {rows.length === 0 && !form && <p className="py-4 text-center text-sm text-muted-foreground" data-testid="bp-empty">No plans yet. Add one so owners can start more businesses.</p>}
          {rows.length > 0 && (
          <SetupCard icon={Briefcase} title="Plans on offer" help="What owners can buy" end={<HeaderChip>{rows.length}</HeaderChip>} bodyClassName="p-0 space-y-0">
          <ul className="divide-y" data-testid="bp-list">
            {rows.map((p) => (
              <li key={p.id}><div className="flex items-center gap-3 p-4" data-testid="bp-row">
                <IconTile tone="projects" className="h-11 w-11"><Briefcase className="h-6 w-6" /></IconTile>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-extrabold">{p.name}{!p.active && <span className="ml-2 text-xs font-semibold text-muted-foreground">Hidden</span>}</p>
                  <p className="text-xs text-muted-foreground">{businessesText(p.businesses)} · {placesText(p.seats)}</p>
                  <p className="text-xs text-muted-foreground">{planPeriods(p).length === 0 ? "No price set, so it is not offered" : <>{p.monthly_price > 0 && <><Money amount={p.monthly_price} currency={currency} /> a month</>}{p.monthly_price > 0 && p.yearly_price > 0 && " · "}{p.yearly_price > 0 && <><Money amount={p.yearly_price} currency={currency} /> a year</>}</>}{p.owners > 0 && ` · ${p.owners} owner${p.owners === 1 ? "" : "s"}`}</p>
                </div>
                <Button type="button" variant="outline" size="icon" aria-label={`Edit ${p.name}`} onClick={() => edit(p)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                <Button type="button" variant="outline" size="icon" aria-label={`Delete ${p.name}`} onClick={() => remove(p)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
              </div></li>
            ))}
          </ul>
          </SetupCard>
          )}
          {form ? (
            <SetupCard icon={form.id ? Pencil : Plus} title={form.id ? "Change plan" : "New plan"} help="Name, limits and prices"><form onSubmit={submit} data-testid="bp-form" className="space-y-3">
              <Field id="bp-name" label="Name"><Input id="bp-name" value={form.name} maxLength={40} onChange={set("name")} className="h-12" data-testid="bp-name" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id="bp-businesses" label="Businesses"><Input id="bp-businesses" inputMode="numeric" value={form.businesses} onChange={set("businesses")} className="h-12" data-testid="bp-businesses" /></Field>
                <Field id="bp-seats" label="People per business"><Input id="bp-seats" inputMode="numeric" value={form.seats} placeholder="Unlimited" onChange={set("seats")} className="h-12" data-testid="bp-seats" /></Field>
                <Field id="bp-monthly" label={`Monthly price (${currency})`}><Input id="bp-monthly" inputMode="decimal" value={form.monthly_price} onChange={set("monthly_price")} className="h-12" data-testid="bp-monthly" /></Field>
                <Field id="bp-yearly" label={`Yearly price (${currency})`}><Input id="bp-yearly" inputMode="decimal" value={form.yearly_price} onChange={set("yearly_price")} className="h-12" data-testid="bp-yearly" /></Field>
              </div>
              <p className="text-xs text-muted-foreground">Leave a price empty to not offer that period. Empty people means unlimited.</p>
              <div className="flex items-center justify-between gap-3"><span className="text-sm font-semibold">On sale</span><Switch checked={form.active} onChange={(v) => setForm((f) => (f ? { ...f, active: v } : f))} label="On sale" testId="bp-active" /></div>
              <div className="flex gap-2"><Button type="submit" className="h-11 flex-1" disabled={busy} data-testid="bp-save">Save plan</Button><Button type="button" variant="outline" className="h-11" onClick={() => setForm(null)}>Cancel</Button></div>
            </form></SetupCard>
          ) : (
            <Button type="button" className="h-11 w-full" onClick={() => setForm(BLANK)} data-testid="bp-add"><Plus className="h-4 w-4" aria-hidden="true" />Add a plan</Button>
          )}
        </>
      )}
    </div>
  );
}
