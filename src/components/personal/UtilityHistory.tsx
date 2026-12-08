"use client";

import { openSigned } from "@/lib/open-signed";
import { Money } from "@/components/ui/money";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Image as ImageIcon, Pencil, Receipt, Trash2 } from "lucide-react";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { HeaderChip, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { UtilityIcon } from "@/components/personal/utility-ui";
import { createClient } from "@/lib/supabase/client";
import { Alert } from "@/components/ui/alert";
import { useConfirm } from "@/components/ui/confirm";
import { useUtilityBills, type ListedBill } from "@/lib/personal/use-utility-bills";
import { history, isKind, kindLabel, monthLabel, monthShort, monthStart, toAwg } from "@/lib/personal/utilities";
import { formatCurrency, formatDate, todayISO } from "@/lib/utils";
import { browserOutbox } from "@/lib/outbox";
import { deleteRow, makeRowApi } from "@/lib/row-outbox";

/** One utility over time: the last six months, the average and the highest, and every bill with when you paid it. */
export function UtilityHistory() {
  const confirm = useConfirm();
  const { rows, error, reload, setError } = useUtilityBills();
  const [kind, setKind] = useState("water");
  useEffect(() => { const k = new URLSearchParams(window.location.search).get("kind"); if (isKind(k)) setKind(k); }, []);

  const mine = useMemo(() => (rows ?? []).filter((r) => r.kind === kind), [rows, kind]);
  const h = useMemo(() => history(mine, kind, monthStart(todayISO())), [mine, kind]);
  const max = Math.max(1, ...h.bars.map((b) => b.usd));

  const openPhoto = async (path: string) => {
    const ok = await openSigned(async () => (await createClient().storage.from("receipts").createSignedUrl(path, 3600)).data?.signedUrl);
    if (!ok) setError("The photo opens when you are online.");
  };
  const remove = async (b: ListedBill) => {
    if (!(await confirm({ title: "Delete this bill?", message: `${kindLabel(b.kind)}, ${monthLabel(b.bill_month)}, ${formatCurrency(Number(b.amount), b.currency)}`, destructive: true }))) return;
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in again to delete.");
      await deleteRow({
        api: makeRowApi(supabase), store: browserOutbox, userId: session.user.id, table: "utility_bills", id: b.id, bucket: "receipts", paths: [b.receipt_path],
        waiting: (await browserOutbox.list().catch(() => [])).find((i) => i.id === b.id) ?? null, label: `${kindLabel(b.kind)} bill`, summary: "Utility bill · delete",
      });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
    }
  };

  return (
    <div className="mx-auto max-w-lg p-4 pb-28 md:p-8 lg:max-w-3xl">
      <BackLink href="/personal/utilities">Utilities</BackLink>
      <PageHeader plain icon={<UtilityIcon kind={kind} />} title={kindLabel(kind)} description="Every bill and when you paid it" actions={<StatusChip soft>{mine.length} bill{mine.length === 1 ? "" : "s"}</StatusChip>} />
      {error && <Alert className="mt-3">{error}</Alert>}

      <div className="mt-4 rounded-2xl border bg-card p-4" data-testid="util-stats">
        <div className="flex gap-6">
          <div><p className="text-xs text-muted-foreground">Average</p><p className="text-xl font-bold tabular-nums" data-testid="util-average"><Money amount={toAwg(h.average)} currency="AWG" /></p></div>
          <div><p className="text-xs text-muted-foreground">Highest</p><p className="text-xl font-bold tabular-nums" data-testid="util-highest"><Money amount={toAwg(h.highest)} currency="AWG" /></p></div>
        </div>
        <div className="mt-4 flex h-24 items-end gap-2" role="img" aria-label="Last six months">
          {h.bars.map((b) => (
            <div key={b.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <div className={`w-full rounded-t ${b.usd > 0 ? "bg-blue-600" : "bg-slate-200 dark:bg-slate-700"}`} style={{ height: `${b.usd > 0 ? Math.max(8, (b.usd / max) * 100) : 4}%` }} />
              <span className="text-xs text-muted-foreground">{monthShort(b.month)}</span>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Shown in florins (AWG). Other currencies are converted.</p>
      </div>

      <SetupCard icon={Receipt} title="Bills" help="Newest first" end={<HeaderChip>{mine.length}</HeaderChip>} className="mt-4" bodyClassName="space-y-0 px-4 py-0" data-testid="util-history">
        {rows === null ? <p className="py-4 text-sm text-muted-foreground">&nbsp;</p> : mine.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">No bills for this utility yet.</p>
        ) : (
          <ul className="divide-y">
            {mine.map((b) => (
              <li key={b.id} className="flex min-h-14 items-center gap-2 py-2" data-testid="util-bill">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{monthLabel(b.bill_month)}{b.provider ? <span className="font-normal text-muted-foreground"> · {b.provider}</span> : null}</span>
                  <span className="block text-[13px] text-muted-foreground">{b.paid_on ? `Paid ${formatDate(b.paid_on)}` : b.due_date ? `Not paid yet · due ${formatDate(b.due_date)}` : "Not paid yet"}{b.payment_ref ? ` · Ref ${b.payment_ref}` : ""}{b.notes ? ` · ${b.notes}` : ""}{b.waiting ? " · waiting to send" : ""}</span>
                </span>
                {b.receipt_path && <Button type="button" variant="ghost" size="icon" onClick={() => openPhoto(b.receipt_path!)} aria-label="Open the photo of this bill" className="text-primary"><ImageIcon className="h-4 w-4" aria-hidden="true" /></Button>}
                <span className="text-[15px] font-bold tabular-nums"><Money amount={Number(b.amount)} currency={b.currency} /></span>
                <Link href={`/personal/utilities/add?id=${b.id}`} aria-label={`Change ${monthLabel(b.bill_month)} bill`} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><Pencil className="h-4 w-4" aria-hidden="true" /></Link>
                <Button type="button" variant="ghost" size="icon" onClick={() => remove(b)} aria-label={`Delete ${monthLabel(b.bill_month)} bill`} className="text-red-600 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
              </li>
            ))}
          </ul>
        )}
      </SetupCard>
      <Link href={`/personal/utilities/add?kind=${kind}`} className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Add a {kindLabel(kind).toLowerCase()} bill</Link>
    </div>
  );
}
