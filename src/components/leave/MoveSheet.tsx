"use client";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { RequestEditForm, type EditValues } from "@/components/leave/RequestEditForm";
import type { DayPart } from "@/lib/leave/days";

export const MOVE_INTRO = "Your current days stay booked until this is approved.";

/**
 * The sheet that moves approved time off to other days: the change form prefilled with the current dates and parts, the days it would leave, and
 * "Send move request". `name` is set when someone else's time off is being moved. `left` is what the person has to spend including the days the
 * original holds (null when not known). `onSend` answers an error text, or null when it worked.
 */
export function MoveSheet({ request, name, holidays, closed, left, minDate, offerApproveNow, onSend, onClose, idPrefix }: {
  request: { from_date: string; from_part: DayPart; to_date: string; to_part: DayPart; mid_part?: DayPart };
  name?: string | null; holidays: ReadonlySet<string>; closed: ReadonlyMap<string, DayPart>; left: number | null; minDate: string; offerApproveNow: boolean;
  onSend: (v: EditValues) => Promise<string | null>; onClose: () => void; idPrefix: string;
}) {
  return (
    <BottomSheet title={name ? `Move ${name}'s time off` : "Move your time off"} onClose={onClose} testId={`${idPrefix}-sheet`}>
      <RequestEditForm initial={{ ...request, note: null }} holidays={holidays} closed={closed} left={left} minDate={minDate} onSave={onSend} onCancel={onClose} idPrefix={idPrefix}
        intro={MOVE_INTRO} offerApproveNow={offerApproveNow} showLeft submitLabel="Send move request" />
    </BottomSheet>
  );
}
