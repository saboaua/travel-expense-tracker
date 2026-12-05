import { NextResponse } from "next/server";
import { isCountry } from "@/lib/holidays/countries";
import { holidaysFor } from "@/lib/holidays/online";
import { dbError, leaveError, withLeaveUser } from "@/lib/leave/server";

export const dynamic = "force-dynamic";

/**
 * Adds a country's national holidays for a year to a business's list. Days already there, or taken off on purpose, stay as they are.
 * body: { orgId, country: "AW", year: 2027 }. Only the owner and HR can do it (the database policy decides).
 */
export async function POST(request: Request) {
  return withLeaveUser(request, "holidays", 60, async ({ supabase }) => {
    const b = (await request.json().catch(() => ({}))) as { orgId?: unknown; country?: unknown; year?: unknown; region?: unknown };
    const year = Number(b.year);
    const now = new Date().getUTCFullYear();
    if (typeof b.orgId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.orgId) || !isCountry(b.country) || !Number.isInteger(year) || year < now - 1 || year > now + 3) return leaveError(null);
    const list = await holidaysFor(b.country, year);
    if (!list.ok) return NextResponse.json({ error: list.reason, code: list.reason }, { status: list.reason === "offline" ? 502 : 404 });
    const region = typeof b.region === "string" && b.region.trim() ? b.region.trim().slice(0, 60) : b.country;
    const { data: had, error: readError } = await supabase.from("leave_holidays").select("holiday_date, name").eq("org_id", b.orgId).gte("holiday_date", `${year}-01-01`).lte("holiday_date", `${year}-12-31`).limit(500);
    if (readError) return dbError(readError.message);
    const known = new Set(((had ?? []) as { holiday_date: string; name: string }[]).map((r) => `${r.holiday_date}|${r.name}`));
    const fresh = list.days.filter((d) => !known.has(`${d.date}|${d.name}`)).map((d) => ({ org_id: b.orgId as string, holiday_date: d.date, name: d.name, region, source: list.source }));
    if (fresh.length) {
      const { error } = await supabase.from("leave_holidays").upsert(fresh, { onConflict: "org_id,holiday_date,name", ignoreDuplicates: true });
      if (error) return dbError(error.message);
    }
    return NextResponse.json({ added: fresh.length, total: list.days.length }, { headers: { "Cache-Control": "no-store" } });
  });
}
export const GET = () => NextResponse.json({ error: "bad_action" }, { status: 405 });
