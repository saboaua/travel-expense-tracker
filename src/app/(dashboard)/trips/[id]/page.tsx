import { PageShell } from "@/components/layout/PageShell";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { ExportMenu } from "@/components/trips/ExportMenu";
import { AccountingExport } from "@/components/accounting/AccountingExport";
import { Money } from "@/components/ui/money";
import { BackLink } from "@/components/ui/page-header";
import { ShareWith } from "@/components/sharing/ShareWith";
import { TripDocuments } from "@/components/documents/TripDocuments";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/session";
import { BarChart3, Camera, ChevronRight, FileText, ListChecks, Pencil, Plane, Plus, Receipt, Ticket } from "lucide-react";
import { PageTitle } from "@/components/layout/PageTitle";
import { SetupCard, StatusChip } from "@/components/ui/setup-card";
import { daysBetween, formatCurrency, formatDate, formatDateRange, todayISO } from "@/lib/utils";
import { getDestinationInfo } from "@/lib/destination";
import { DestinationPhoto } from "@/components/DestinationPhoto";
import { categorySlices } from "@/lib/reports";
import { ExpenseList } from "@/components/expenses/expense-list";
import { TripStatusToggle } from "@/components/trips/trip-status-toggle";
import { CategoryDonut } from "@/components/reports/CategoryDonut";
import { DocumentsManager } from "@/components/documents/DocumentsManager";
import { currentPassport, tripPassportCheck } from "@/lib/documents";
import { EXPENSE_COLS, FLIGHT_COLS, TRIP_COLS, TRIP_COLS_BASE, withColumnFallback } from "@/lib/columns";
import { hotelOf } from "@/lib/hotel";
import { TripHotel } from "@/components/trips/TripHotel";
import { TripFlights } from "@/components/flights/TripFlights";
import type { TripFlight } from "@/lib/flights";
import { EntryCardTile } from "@/components/trips/EntryCardTile";
import { DETAILS_COLS, cleanDetails, entryStatus, homeFlight, isConfirmationPaper, missingDetails } from "@/lib/entry-card";

function Tile({ label, value, sub, wide }: { label: string; value: React.ReactNode; sub?: string; wide?: boolean }) {
  return (
    <div className={`rounded-2xl border bg-card p-4 shadow-sm sm:p-5 ${wide ? "col-span-2 lg:col-span-1" : ""}`}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1.5 truncate font-mono text-2xl font-bold tracking-tight sm:text-3xl">{value}</p>
      <p className="mt-1 min-h-[1rem] truncate text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

const actionBtn = cn(buttonVariants({ variant: "outline" }), "px-3");

export default async function TripDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ docs_failed?: string }> }) {
  const { id } = await params;
  const { docs_failed } = await searchParams;
  const supabase = await createClient();
  const user = await getCurrentUser();
  // Failsafe: the middleware already sends signed-out visitors away; if one ever got here, never run a query without an owner
  if (!user) redirect("/login");

  const { data: tripRow } = await withColumnFallback((cols) => supabase.from("trips").select(cols).eq("id", id).eq("user_id", user?.id).single(), TRIP_COLS, TRIP_COLS_BASE);
  const trip = tripRow as unknown as { id: string; name: string; destination: string | null; category: string | null; start_date: string; end_date: string | null; currency: string; status: string; notes: string | null; hotel_name?: string | null; hotel_address?: string | null } | null;
  if (!trip) notFound();

  const { data: expenses } = await supabase.from("expenses").select(EXPENSE_COLS).eq("trip_id", id).order("expense_date", { ascending: false });
  const list = expenses || [];

  const { data: passportDocs } = await supabase.from("travel_documents").select("kind, expiry_date").eq("user_id", user?.id).eq("kind", "passport");
  const passport = currentPassport(passportDocs || []);
  const passportCheck = passport?.expiry_date ? tripPassportCheck(passport.expiry_date, trip.end_date || trip.start_date) : null;

  // Flights are optional: an older database without the table simply shows none
  const { data: flightRows } = await supabase.from("trip_flights").select(FLIGHT_COLS).eq("trip_id", id).eq("user_id", user.id);
  const flights = (flightRows ?? []) as unknown as TripFlight[];
  const { count: paperRows } = await supabase.from("trip_papers").select("id", { count: "exact", head: true }).eq("trip_id", id);
  const paperCount = paperRows ?? 0;
  // The Aruba re-entry card: only when the trip ends with a flight home to Aruba, and only once its table exists
  const home = homeFlight(flights);
  let entryCard: { status: ReturnType<typeof entryStatus>; flightText: string } | null = null;
  if (home && trip.status !== "completed") {
    const [det, doneRow, paperTitles] = await Promise.all([
      supabase.from("entry_card_details").select(DETAILS_COLS).eq("user_id", user.id).maybeSingle(),
      supabase.from("trip_entry_cards").select("done_at").eq("trip_id", id).maybeSingle(),
      supabase.from("trip_papers").select("title").eq("trip_id", id),
    ]);
    if (!det.error && !doneRow.error) {
      const done = !!doneRow.data || (paperTitles.data ?? []).some((p) => isConfirmationPaper(String(p.title ?? "")));
      const flightDay = home.flight_date;
      if (flightDay >= todayISO() || done) {
        entryCard = {
          status: entryStatus({ today: todayISO(), flightDay, done, missing: missingDetails(cleanDetails(det.data), passport?.expiry_date ?? null) }),
          flightText: `Flight ${home.flight_number} \u00b7 ${formatDate(flightDay)}`,
        };
      }
    }
  }
  const checklistRows = await supabase.from("trip_checklist_items").select("done").eq("trip_id", id);
  const checklist = checklistRows.error ? null : { total: (checklistRows.data ?? []).length, done: (checklistRows.data ?? []).filter((r) => r.done).length };

  const today = todayISO();
  const endDate: string = trip.end_date || trip.start_date;
  const completed = trip.status === "completed";
  const upcoming = trip.start_date > today;
  const passed = endDate < today;

  // Full converted total in USD (uses the frozen amount_usd when present)
  const usdOf = (e: (typeof list)[number]) =>
    e.amount_usd != null ? Number(e.amount_usd) : e.currency === "USD" || !e.currency ? Number(e.amount) : null;
  const usdTotal = list.reduce((sum, e) => sum + (usdOf(e) ?? 0), 0);

  // Original-currency totals for non-USD expenses
  const otherByCurrency: Record<string, number> = {};
  list.forEach((e) => {
    const code = (e.currency || trip.currency || "USD").toUpperCase();
    if (code !== "USD") otherByCurrency[code] = (otherByCurrency[code] || 0) + Number(e.amount);
  });
  const otherCurrencies = Object.entries(otherByCurrency);
  const primaryOther = otherCurrencies.length ? otherCurrencies.reduce((best, cur) => (cur[1] > best[1] ? cur : best)) : null;

  const withReceipts = list.filter((e) => e.receipt_path).length;
  const biggest = list.reduce<(typeof list)[number] | null>((b, e) => ((usdOf(e) ?? 0) > (b ? usdOf(b) ?? 0 : -1) ? e : b), null);

  // Average per day while travelling (days elapsed, capped at the trip length)
  const elapsedDays = upcoming ? 0 : daysBetween(trip.start_date, passed ? endDate : today) + 1;
  const perDay = elapsedDays > 0 ? usdTotal / elapsedDays : null;

  const cats = new Map<string, number>();
  list.forEach((e) => {
    const v = usdOf(e);
    if (v != null) cats.set(e.category || "Other", (cats.get(e.category || "Other") || 0) + v);
  });
  const slices = categorySlices(cats, usdTotal);

  const info = await getDestinationInfo(trip.destination);

  // Status chip next to the title: blue for what is going on, amber when the dates passed but the trip is still open
  let badge: { label: string; cls: string };
  if (completed) badge = { label: "Completed", cls: "bg-muted text-muted-foreground" };
  else if (upcoming) {
    const d = daysBetween(today, trip.start_date);
    badge = { label: `Upcoming \u00b7 ${d} day${d !== 1 ? "s" : ""} left`, cls: "border-primary/25 bg-primary/10 text-primary" };
  } else if (!passed) {
    const total = daysBetween(trip.start_date, endDate) + 1;
    badge = { label: `In progress \u00b7 Day ${elapsedDays} of ${total}`, cls: "border-primary/25 bg-primary/10 text-primary" };
  } else badge = { label: "Passed \u00b7 still active", cls: "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300" };

  return (
    <PageShell size="wide" className="pb-28 md:pb-8">
      <BackLink href="/trips">Trips</BackLink>

      <PageTitle
        title={trip.name}
        sub={[trip.destination, formatDateRange(trip.start_date, trip.end_date), trip.category].filter(Boolean).join(" \u00b7 ")}
        icon={Plane}
        tone="travel"
        chips={<StatusChip className={badge.cls}>{badge.label}</StatusChip>}
        actions={
          <Link href={`/trips/${id}/add-expense`} className={cn(buttonVariants(), "gap-2 px-4")}>
            <Camera className="h-4 w-4" /> Add expense
          </Link>
        }
      />

      <div className="-mt-2 space-y-3">
        {info?.imageUrl && (
          <div className="relative h-32 overflow-hidden rounded-2xl border bg-gradient-to-br from-slate-800 to-slate-600 md:h-40">
            <DestinationPhoto src={info.imageUrl} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 sm:max-w-md">
          <Link href={`/trips/${id}/edit`} className={actionBtn}>
            <Pencil className="h-4 w-4" /> Edit
          </Link>
          <ExportMenu tripId={id} className={`${actionBtn} w-full`} />
        </div>
        <AccountingExport target={{ scope: "trip", id }} className={`${actionBtn} w-full sm:max-w-md`} />
        {trip.notes && <p className="whitespace-pre-wrap rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">{trip.notes}</p>}
        {info?.summary && (
          <p className="line-clamp-2 px-1 text-xs text-muted-foreground">
            {info.summary} <span className="opacity-70">(Wikipedia)</span>
          </p>
        )}
      </div>

      {/* One column on a phone, in this order. From 1024px: the trip itself on the left, papers, checklist and documents on the right */}
      <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start lg:gap-x-6 lg:gap-y-6 lg:space-y-0">
              <TripFlights tripId={id} tripName={trip.name} tripStart={trip.start_date} tripEnd={endDate} userId={user.id} flights={flights} />

              {entryCard && <EntryCardTile tripId={id} status={entryCard.status} flightText={entryCard.flightText} />}

              <TripHotel tripId={id} hotel={hotelOf(trip)} />

              <ShareWith kind="trip" itemId={id} />
              <TripDocuments kind="business" tripId={id} />

              <TripStatusToggle tripId={id} status={trip.status} ended={passed} endLabel={formatDateRange(endDate)} />

              {/* The second money tile only appears when it says something new: a trip in another currency */}
              <div className={`grid grid-cols-2 gap-3 md:gap-4 ${primaryOther || (trip.currency && trip.currency !== "USD") ? "lg:grid-cols-2 xl:grid-cols-4" : "lg:grid-cols-2 xl:grid-cols-3"}`}>
                <Tile wide={!primaryOther && !(trip.currency && trip.currency !== "USD")} label="Total in USD" value={<Money amount={usdTotal} currency="USD" />} sub={biggest && list.length > 1 ? `Biggest: ${formatCurrency(usdOf(biggest) ?? 0, "USD")}${biggest.merchant ? ` \u00b7 ${biggest.merchant}` : ""}` : undefined} />
                {primaryOther ? (
                  <Tile
                    label={otherCurrencies.length > 1 ? "Other currencies" : `In ${primaryOther[0]}`}
                    value={<Money amount={primaryOther[1]} currency={primaryOther[0]} />}
                    sub={otherCurrencies.length > 1 ? otherCurrencies.map(([c, a]) => `${c} ${formatCurrency(a, c)}`).join(" \u00b7 ") : undefined}
                  />
                ) : trip.currency && trip.currency !== "USD" ? (
                  <Tile label={`In ${trip.currency}`} value={<Money amount={list.reduce((s, e) => s + Number(e.amount), 0)} currency={trip.currency} />} />
                ) : null}
                <Tile label="Expenses" value={String(list.length)} sub={list.length ? `${withReceipts} with receipt photo${withReceipts !== 1 ? "s" : ""}` : "None yet"} />
                <Tile label="Average per day" value={perDay != null ? <Money amount={perDay} currency="USD" /> : "\u2014"} sub={upcoming ? "Starts soon" : `${elapsedDays} day${elapsedDays !== 1 ? "s" : ""}`} />
              </div>

              {slices.length > 0 && (
                <SetupCard icon={BarChart3} title="Spending by category" help="Share of this trip's total in USD">
                  <CategoryDonut slices={slices} total={usdTotal} fmt={(n) => formatCurrency(n, "USD")} />
                </SetupCard>
              )}
        <div className="space-y-6 lg:col-start-2 lg:row-start-1 lg:row-span-6 lg:self-start">
        <SetupCard icon={Ticket} title="Trip papers" help="Transfers, tickets and booking details. Removed a week after the trip ends." bodyClassName="space-y-0 p-0">
          <Link href={`/trips/${id}/papers`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" data-testid="trip-papers-link">
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">Trip papers{paperCount > 0 && <span className="ml-1.5 text-muted-foreground">{paperCount}</span>}</span><span className="block text-[13px] text-muted-foreground">Open papers</span></span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        </SetupCard>

        {checklist && (
          <SetupCard icon={ListChecks} title="Checklist" help="Things to pack and do before you go. Only you see it." bodyClassName="space-y-0 p-0">
            <Link href={`/trips/${id}/checklist`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" data-testid="trip-checklist-link">
              <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">Checklist{checklist.total > 0 && <span className="ml-1.5 text-muted-foreground">{checklist.done} of {checklist.total}</span>}</span><span className="block text-[13px] text-muted-foreground">Open checklist</span></span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </SetupCard>
        )}

        <SetupCard icon={FileText} title="Documents" help="Tickets, bookings, visa and insurance for this trip, kept private." bodyClassName="space-y-3 p-4">
          {Number(docs_failed) > 0 && (
            <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              {docs_failed} document{Number(docs_failed) !== 1 ? "s" : ""} could not be uploaded when the trip was created. Add {Number(docs_failed) !== 1 ? "them" : "it"} below.
            </p>
          )}
          {passportCheck && !passportCheck.ok && !completed && (
            <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              Your passport expires {formatDate(passport!.expiry_date as string)}. Most destinations want it valid until {formatDate(passportCheck.mustBeValidUntil)} for this trip.{" "}
              <Link href="/documents" className="font-medium underline">Check my passport</Link>
            </p>
          )}
          <DocumentsManager tripId={id} />
        </SetupCard>
        </div>
        <SetupCard icon={Receipt} title="Expenses" help="Newest first" end={<Link href={`/trips/${id}/add-expense`} className={cn(buttonVariants({ variant: "onBrand" }), "h-8 gap-1.5 px-3 text-xs md:h-8")}><Plus className="h-3.5 w-3.5" /> Add</Link>}>
          <ExpenseList expenses={list} currency={trip.currency} tripId={id} />
        </SetupCard>
      </div>
    </PageShell>
  );
}
