import { PageShell } from "@/components/layout/PageShell";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/session";
import { Card, CardContent } from "@/components/ui/card";
import { TripsList } from "@/components/trips/TripsList";
import type { ListTrip } from "@/lib/trips-list";
import { StatusChip } from "@/components/ui/setup-card";
import { Button } from "@/components/ui/button";
import { Plus, Plane } from "lucide-react";
import { todayISO } from "@/lib/utils";
import { BusinessHeader, BusinessTabs } from "@/components/layout/BusinessTabs";
import { FLIGHT_COLS, withColumnFallback } from "@/lib/columns";
import { hotelOf } from "@/lib/hotel";
import { flightLine, type TripFlight } from "@/lib/flights";
import { SharedTrips } from "@/components/sharing/SharedTrips";

export const metadata = { title: "Business" };

type Expense = { amount: number; amount_usd?: number | null; currency?: string | null };
type Trip = {
  id: string;
  name: string;
  destination: string | null;
  hotel_name?: string | null;
  hotel_address?: string | null;
  start_date: string;
  end_date: string | null;
  status: string;
  notes?: string | null;
  expenses?: Expense[];
};

function tripTotal(trip: Trip) {
  return (
    trip.expenses?.reduce((sum, e) => {
      if (e.amount_usd != null) return sum + Number(e.amount_usd);
      if (!e.currency || e.currency === "USD") return sum + Number(e.amount);
      return sum;
    }, 0) || 0
  );
}

export default async function TripsPage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  // Failsafe: the middleware already sends signed-out visitors away; if one ever got here, never run a query without an owner
  if (!user) redirect("/login");

  const LIST = "id, name, destination, start_date, end_date, status, notes, expenses(amount, amount_usd, currency)";
  const { data } = await withColumnFallback(
    (cols) => supabase.from("trips").select(cols).eq("user_id", user?.id).order("start_date", { ascending: false }),
    `${LIST}, hotel_name, hotel_address`,
    LIST,
  );

  const trips = (data || []) as unknown as Trip[];

  // The next flight per trip, for the line on each card (none when the table does not exist yet)
  const { data: flightRows } = await supabase.from("trip_flights").select(FLIGHT_COLS).eq("user_id", user.id);
  const byTrip = new Map<string, TripFlight[]>();
  for (const f of (flightRows ?? []) as unknown as TripFlight[]) byTrip.set(f.trip_id, [...(byTrip.get(f.trip_id) ?? []), f]);
  const lineFor = (tripId: string) => flightLine(byTrip.get(tripId) ?? [], Date.now());
  const listTrips: ListTrip[] = trips.map((t) => ({
    id: t.id,
    name: t.name,
    destination: t.destination,
    start_date: t.start_date,
    end_date: t.end_date,
    status: t.status,
    notes: t.notes ?? null,
    total: tripTotal(t),
    count: t.expenses?.length || 0,
    flight: lineFor(t.id),
    hotel: hotelOf(t)?.name ?? null,
  }));

  return (
    <PageShell size="wide" className="space-y-4">
      <BusinessHeader
        description="Scan receipts and see what each trip cost you"
        chips={trips.length > 0 ? <StatusChip soft>{trips.filter((t) => t.status !== "completed").length} active</StatusChip> : undefined}
        actions={<Link href="/trips/new"><Button className="w-full gap-2 sm:w-auto"><Plus className="h-4 w-4" />New trip</Button></Link>}
      />
      <BusinessTabs title="Trips" description="Manage your business travels and track expenses" />

      {trips.length === 0 ? (
        <Card className="mt-8">
          <CardContent className="py-16 text-center">
            <Plane className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
            <p className="mb-4 text-muted-foreground">No trips yet</p>
            <Link href="/trips/new">
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Create your first trip
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <TripsList trips={listTrips} today={todayISO()} />
      )}

      <SharedTrips kind="trip" />
    </PageShell>
  );
}
