"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/leave/parts";
import { RangePicker } from "@/components/leave/RangePicker";
import { fmtDays, isIsoDate, hasMiddle, requestLines, totalHalves, validParts, type DayPart } from "@/lib/leave/days";
import { rangeText } from "@/lib/leave/format";

export type EditValues = { from: string; to: string; fromPart: DayPart; toPart: DayPart; midPart: DayPart; note: string; /** "Approve right away" ticked (only when the form offers it) */ approveNow?: boolean };
type Initial = { from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; mid_part?: DayPart; note: string | null };
const WHY: Record<string, string> = { weekend: "weekend", holiday: "holiday", closed: "company closed" };

/**
 * The dates, parts and note of a waiting request, filled in, with the same day count preview as the request form. Used inside a sheet or a card by the
 * signed-in page and the private link page. `onSave` answers an error text, or null when it worked. `left` is what the person has to spend including the
 * days this request already holds (null when not known); `minDate` stops a person picking the past (leave it out for HR changing someone else's).
 * The same form moves approved time off: `submitLabel`, `intro` (a line above the days), `offerApproveNow` (the "Approve right away" box) and
 * `showLeft` (the preview says how many days the person will have left) turn it into the move form.
 */
export function RequestEditForm({ initial, holidays, closed, left, minDate, onSave, onCancel, idPrefix = "ed", submitLabel = "Save changes", intro, offerApproveNow = false, showLeft = false }: {
  initial: Initial; holidays: ReadonlySet<string>; closed: ReadonlyMap<string, DayPart>; left: number | null; minDate?: string;
  onSave: (v: EditValues) => Promise<string | null>; onCancel: () => void; idPrefix?: string;
  submitLabel?: string; intro?: string; offerApproveNow?: boolean; showLeft?: boolean;
}) {
  const oneDay = initial.from_date === initial.to_date;
  const [from, setFrom] = useState(initial.from_date);
  const [to, setTo] = useState(oneDay ? "" : initial.to_date);
  const [fromPart, setFromPart] = useState<DayPart>(oneDay ? (initial.from_part === "full" ? initial.to_part : initial.from_part) : initial.from_part);
  const [toPart, setToPart] = useState<DayPart>(oneDay ? "full" : initial.to_part);
  const [midPart, setMidPart] = useState<DayPart>(initial.mid_part ?? "full");
  const [note, setNote] = useState(initial.note ?? "");
  const [approveNow, setApproveNow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const single = !!from && (!to || to === from);
  const end = to || from;
  const lastPart = single ? fromPart : toPart;
  const middle = hasMiddle(from, end);
  const mid: DayPart = middle ? midPart : "full";
  const ready = isIsoDate(from) && isIsoDate(end) && validParts(from, fromPart, end, lastPart);
  const lines = useMemo(() => (ready ? requestLines(from, fromPart, end, lastPart, holidays, closed, mid) : []), [ready, from, end, fromPart, lastPart, holidays, closed, mid]);
  const days = totalHalves(lines) / 2;
  const id = (n: string) => `${idPrefix}-${n}`;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return setError("Pick the first and last day.");
    setBusy(true); setError(null);
    const err = await onSave({ from, to: end, fromPart, toPart: lastPart, midPart: mid, note: note.trim(), ...(offerApproveNow ? { approveNow } : {}) });
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={save} className="space-y-3" data-testid="request-edit-form">
      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" data-testid="ed-error">{error}</p>}
      {intro && <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground" data-testid="ed-intro">{intro}</p>}
      <RangePicker idPrefix={idPrefix} testPrefix="ed" from={from} to={to} fromPart={fromPart} toPart={toPart} midPart={midPart} onRange={(f, t) => { setFrom(f); setTo(t); }} onFromPart={setFromPart} onToPart={setToPart} onMidPart={setMidPart} today={minDate ?? from} bounds={minDate ? { min: minDate } : undefined} holidays={holidays} closed={closed} lines={lines} />
      <Field id={id("note")} label="Note (optional)"><Input id={id("note")} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className="h-12" data-testid="ed-note" /></Field>
      {offerApproveNow && <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} className="h-5 w-5" data-testid="ed-approve-now" /> Approve right away</label>}
      {ready && (
        <div className="rounded-xl bg-muted p-3 text-sm" aria-live="polite" data-testid="ed-preview">
          <b className="block text-[15px]" data-testid="ed-days">{fmtDays(days)} {days === 1 ? "day" : "days"} will come off</b>
          {showLeft && left != null && <span className="block text-sm" data-testid="ed-left">You will have <b>{fmtDays(left - days)}</b> {left - days === 1 ? "day" : "days"} left</span>}
          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            {lines.filter((l) => l.halves === 0 || l.part !== "full").map((l) => <li key={l.date}>{rangeText(l.date, l.part, l.date, l.part)}{l.halves === 0 ? `: not counted (${WHY[l.why]})` : l.halves === 1 ? ": half a day" : ""}</li>)}
          </ul>
          {left != null && days > left && <p className="mt-1 text-xs font-semibold text-red-700 dark:text-red-300">That is more than the {fmtDays(left)} days available.</p>}
        </div>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={onCancel} data-testid="ed-cancel">Cancel</Button>
        <Button type="submit" className="h-11 flex-1" disabled={busy || !ready} data-testid="ed-save">{submitLabel}</Button>
      </div>
    </form>
  );
}
