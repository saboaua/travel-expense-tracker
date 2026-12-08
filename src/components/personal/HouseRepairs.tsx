"use client";

import { TileButton } from "@/components/ui/TileButton";
import { Button } from "@/components/ui/button";
import { ToggleChip } from "@/components/ui/chip";
import { Home } from "lucide-react";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { SetupCard, StatusChip } from "@/components/ui/setup-card";
import { setupNeeded } from "@/lib/setup-message";
import { Money } from "@/components/ui/money";
import { useEffect, useMemo, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Alert } from "@/components/ui/alert";
import { openSigned } from "@/lib/open-signed";
import { fetchAll } from "@/lib/personal/fetch-all";
import { PERSONAL_SPEND_COLS, PERSONAL_SPEND_COLS_BASE, PERSONAL_SPEND_COLS_MID, withColumnFallback3 } from "@/lib/columns";
import { convert, convertedCount, dominantCurrency, round2 } from "@/lib/personal/money";
import { AREA_PREFIX, filterHouse, houseSpends, type SpendRow } from "@/lib/personal/quick-spend";
import { formatDate, todayISO } from "@/lib/utils";
import { PAGE_WIDTH } from "@/components/layout/PageShell";

/** Everything spent on the house this year: quick spends categorised House, or attached to a project. */
export function HouseRepairs() {
  const year = todayISO().slice(0, 4);
  const [rows, setRows] = useState<SpendRow[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [by, setBy] = useState("all");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      let data: unknown[] = [];
      let e: { message: string } | null = null;
      try {
        // page through every row: the server hands back at most 1000 at a time
        data = await fetchAll<unknown>((from, to) => withColumnFallback3((cols) => supabase.from("personal_spends").select(cols).gte("expense_date", `${year}-01-01`).order("expense_date", { ascending: false }).order("id").range(from, to), PERSONAL_SPEND_COLS, PERSONAL_SPEND_COLS_MID, PERSONAL_SPEND_COLS_BASE) as unknown as PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>);
      } catch (err) { e = { message: err instanceof Error ? err.message : "" }; }
      if (e) { setRows([]); setError(/relation|schema cache/i.test(e.message) ? setupNeeded("Quick spend","migration_quick_spend.sql") : "Could not load your spending. Check your connection."); return; }
      setRows(houseSpends((data ?? []) as unknown as SpendRow[], year));
      const { data: ps } = await supabase.from("personal_projects").select("id, name").eq("kind", "home_project").limit(200);
      setNames(Object.fromEntries(((ps ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name])));
    })();
  }, [year]);

  const projectsUsed = useMemo(() => [...new Set((rows ?? []).map((r) => r.project_id).filter((x): x is string => !!x && !!names[x]))], [rows, names]);
  const areasUsed = useMemo(() => [...new Set((rows ?? []).map((r) => r.house_area).filter((x): x is string => !!x))].sort(), [rows]);
  const shown = useMemo(() => filterHouse(rows ?? [], by), [rows, by]);
  // Everything is shown in one currency (AWG or USD, whichever the rows use more); a row in the other keeps its own amount underneath
  const cur = useMemo(() => dominantCurrency(rows), [rows]);
  const inCur = (r: SpendRow) => convert(Number(r.amount), r.currency, cur, r.amount_usd == null ? null : Number(r.amount_usd));
  const total = round2(shown.reduce((t, r) => t + (inCur(r) ?? 0), 0));
  const converted = convertedCount(shown, cur);
  const hasLoose = (rows ?? []).some((r) => !r.project_id && !r.house_area);

  const openInvoice = async (path: string) => {
    const ok = await openSigned(async () => (await createClient().storage.from("receipts").createSignedUrl(path, 3600)).data?.signedUrl);
    if (!ok) setError("The invoice photo opens when you are online.");
  };

  return (
    <div className={`${PAGE_WIDTH.wide} p-4 pb-28 md:p-8 lg:grid lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start lg:gap-x-8`}>
      <div className="lg:col-span-2">
      <BackLink href="/personal/spend">Quick spend</BackLink>
      <PageHeader plain icon={<TileButton id="house" icon={Home} tone="house" />} title="House & repairs" actions={<StatusChip soft>{year} · {rows ? `${rows.length} item${rows.length === 1 ? "" : "s"}` : "\u00a0"}</StatusChip>} />
      {error && <Alert className="mt-3">{error}</Alert>}
      </div>

      <div className="lg:col-start-1 lg:row-start-2 lg:sticky lg:top-4">
      <SetupCard icon={Home} title="Spent on the house" className="mt-4" bodyClassName="p-4">
        <p className="text-[28px] font-bold tabular-nums leading-none text-blue-700 dark:text-blue-300" data-testid="house-total"><Money amount={total} currency={cur} /> <span className="text-sm font-semibold text-foreground">spent in {year}</span></p>
        {converted > 0 && <p className="mt-1 text-xs text-muted-foreground" data-testid="house-converted">{converted === 1 ? "One entry is" : `${converted} entries are`} in {cur === "AWG" ? "USD" : "AWG"} and added at the fixed rate, 1 USD = 1.79 AWG.</p>}
      </SetupCard>

      {(projectsUsed.length > 0 || areasUsed.length > 0 || hasLoose) && (
        <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:items-start lg:overflow-visible lg:px-0" role="group" aria-label="Filter">
          <ToggleChip onClick={() => setBy("all")} on={by === "all"}>All</ToggleChip>
          {projectsUsed.map((id) => <ToggleChip key={id} onClick={() => setBy(id)} on={by === id}>{names[id]}</ToggleChip>)}
          {areasUsed.map((a) => <ToggleChip key={a} onClick={() => setBy(`${AREA_PREFIX}${a}`)} on={by === `${AREA_PREFIX}${a}`}>{a}</ToggleChip>)}
          {hasLoose && <ToggleChip onClick={() => setBy("none")} on={by === "none"}>No project</ToggleChip>}
        </div>
      )}

      </div>

      <SetupCard icon={Home} title="Spends" className="mt-3 lg:col-start-2 lg:row-start-2 lg:mt-4" bodyClassName="px-4 py-0" data-testid="house-list">
        {rows === null ? <p className="py-4 text-sm text-muted-foreground">&nbsp;</p> : shown.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">Nothing yet. In Quick spend, choose the category House.</p>
        ) : (
          <ul className="divide-y">
            {shown.map((r) => (
              <li key={r.id} className="flex min-h-14 items-center gap-3 py-2" data-testid="house-row">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{r.merchant || r.category}</span>
                  <span className="block text-[13px] text-muted-foreground">{formatDate(r.expense_date)} · {r.project_id && names[r.project_id] ? names[r.project_id] : r.house_area ? r.house_area : "No project or area"}</span>
                </span>
                {r.receipt_path && (
                  <Button variant="ghost" type="button" onClick={() => openInvoice(r.receipt_path!)} className="h-auto min-h-0 justify-start whitespace-normal font-normal md:h-auto inline-flex min-h-11 items-center gap-1 rounded-full bg-blue-50 px-2.5 text-[13px] font-semibold text-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-blue-950 dark:text-blue-200"><ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />Invoice</Button>
                )}
                <span className="text-right">
                  <span className="block text-[15px] font-bold tabular-nums"><Money amount={inCur(r) ?? Number(r.amount)} currency={inCur(r) == null ? r.currency : cur} /></span>
                  {r.currency !== cur && <span className="block text-xs text-muted-foreground tabular-nums" data-testid="house-original"><Money amount={Number(r.amount)} currency={r.currency} /></span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SetupCard>
    </div>
  );
}
