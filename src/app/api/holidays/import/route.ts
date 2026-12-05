import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isCountry } from "@/lib/holidays/countries";
import { holidaysFor } from "@/lib/holidays/online";

export const dynamic = "force-dynamic";

/**
 * Adds a country's national holidays for a year to the signed-in person's own list: worked out here for Aruba, from a public holiday
 * list for other countries. Days they already have stay as they are. body: { country: "AW", year: 2027 }
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { country?: unknown; year?: unknown };
  const year = Number(b.year);
  const now = new Date().getUTCFullYear();
  if (!isCountry(b.country) || !Number.isInteger(year) || year < now - 1 || year > now + 3) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const list = await holidaysFor(b.country, year);
  if (!list.ok) return NextResponse.json({ error: list.reason }, { status: list.reason === "offline" ? 502 : 404 });
  const rows = list.days.map((d) => ({ user_id: user.id, holiday_date: d.date, name: d.name, country: b.country as string, source: list.source }));
  const { data: had } = await supabase.from("holidays").select("holiday_date, name").eq("user_id", user.id).gte("holiday_date", `${year}-01-01`).lte("holiday_date", `${year}-12-31`).limit(500);
  const known = new Set(((had ?? []) as { holiday_date: string; name: string }[]).map((r) => `${r.holiday_date}|${r.name}`));
  const fresh = rows.filter((r) => !known.has(`${r.holiday_date}|${r.name}`));
  if (fresh.length) {
    const { error } = await supabase.from("holidays").upsert(fresh, { onConflict: "user_id,holiday_date,name", ignoreDuplicates: true });
    if (error) return NextResponse.json({ error: /relation|schema cache|does not exist/i.test(error.message) ? "setup" : "save_failed" }, { status: 500 });
  }
  return NextResponse.json({ added: fresh.length, total: rows.length }, { headers: { "Cache-Control": "no-store" } });
}
export const GET = () => NextResponse.json({ error: "bad_action" }, { status: 405 });
