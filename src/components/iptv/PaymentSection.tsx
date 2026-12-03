"use client";

import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { DEFAULT_RATE, feeAwg, type PaymentInput } from "@/lib/iptv-money";

const field = "flex flex-col gap-1.5 text-sm font-medium";
export const blankPayment = (today: string): PaymentInput => ({ price: "", fee: "", rate: String(DEFAULT_RATE), status: "pending", paidAmount: "", paidOn: today });

const n = (s: string) => { const v = Number(s.replace(",", ".")); return s.trim() && Number.isFinite(v) ? v : null; };
const awg = (v: number) => `AWG ${v.toFixed(2)}`;

/** The payment of one subscription period: what the client pays (AWG), what you pay your provider (USD), paid or pending, and the profit. */
export function PaymentSection({ value, onChange, period }: { value: PaymentInput; onChange: (v: PaymentInput) => void; period?: string }) {
  const set = (patch: Partial<PaymentInput>) => onChange({ ...value, ...patch });
  const price = n(value.price), paid = n(value.paidAmount), fee = n(value.fee), rate = n(value.rate) ?? DEFAULT_RATE;
  const feeA = fee == null ? null : feeAwg({ fee_usd: fee, rate });
  const received = value.status === "paid" ? (paid ?? price) : null;
  const profit = received != null ? received - (feeA ?? 0) : null;
  return (
    <>
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Payment</h2>
      <Card className="space-y-3.5 p-4" data-testid="iptv-payment">
        {period && <p className="text-sm text-muted-foreground">Current period: {period}</p>}
        <div className="grid grid-cols-2 gap-3">
          <label className={field}>Price I charge (AWG)<Input inputMode="decimal" value={value.price} onChange={(e) => set({ price: e.target.value })} placeholder="150.00" data-testid="pay-price" /></label>
          <label className={field}>Provider fee I pay (USD)<Input inputMode="decimal" value={value.fee} onChange={(e) => set({ fee: e.target.value })} placeholder="60.00" data-testid="pay-fee" /></label>
        </div>
        <label className={field}>Rate used (AWG per 1 USD)<Input inputMode="decimal" value={value.rate} onChange={(e) => set({ rate: e.target.value })} data-testid="pay-rate" /></label>
        <div>
          <span className="mb-1.5 block text-sm font-medium">Did the client pay?</span>
          <div role="group" aria-label="Payment status" className="flex gap-1 rounded-xl bg-muted p-1">
            {([["paid", "Paid"], ["pending", "Pending"]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={value.status === k} onClick={() => set({ status: k, paidAmount: k === "paid" && !value.paidAmount ? value.price : value.paidAmount })} data-testid={`pay-${k}`} className={cn("min-h-11 flex-1 rounded-lg text-sm", value.status === k ? "bg-background font-semibold shadow-sm" : "text-muted-foreground")}>{l}</button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={field}>Amount paid (AWG)<Input inputMode="decimal" value={value.paidAmount} onChange={(e) => set({ paidAmount: e.target.value })} data-testid="pay-amount" /></label>
          {value.status === "paid" && <label className={field}>Paid on<Input type="date" value={value.paidOn} onChange={(e) => set({ paidOn: e.target.value })} data-testid="pay-date" /></label>}
        </div>
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-testid="pay-profit">
          {profit != null ? <>Profit this period: <b>{awg(profit)}</b>{feeA != null && <span className="text-muted-foreground"> (fee {awg(feeA)})</span>}</> : value.status === "pending" ? "Profit shows once the client has paid." : "Enter the amount paid to see the profit."}
        </p>
      </Card>
    </>
  );
}
