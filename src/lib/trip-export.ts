import type { SupabaseClient } from "@supabase/supabase-js";
import { EXPENSE_COLS, TRIP_EXPORT_COLS } from "@/lib/columns";
import type { buildTripWorkbook } from "@/lib/export";

type WorkbookInput = Parameters<typeof buildTripWorkbook>[0];

/** A person's own trip with its expenses and the details the report header needs. Null when the trip is not theirs. */
export async function loadTripExport(supabase: SupabaseClient, userId: string, tripId: string) {
  const { data: trip } = await supabase.from("trips").select(TRIP_EXPORT_COLS).eq("id", tripId).eq("user_id", userId).single();
  if (!trip) return null;
  const { data: expenses } = await supabase.from("expenses").select(EXPENSE_COLS).eq("trip_id", tripId).order("expense_date", { ascending: true });
  const { data: profile } = await supabase.from("profiles").select("full_name, first_name, last_name, company_name").eq("id", userId).single();
  const userName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || profile?.full_name || undefined;
  const input: WorkbookInput = {
    id: trip.id, name: trip.name, start_date: trip.start_date, destination: trip.destination, end_date: trip.end_date,
    currency: trip.currency, status: trip.status, expenses: expenses || [], userName, companyName: profile?.company_name || undefined,
  };
  return { trip, expenses: expenses || [], input };
}
