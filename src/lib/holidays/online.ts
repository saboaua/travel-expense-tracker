import { BUILT_IN, type HolidayDay } from "@/lib/holidays/rules";

export type HolidayList = { ok: true; days: HolidayDay[]; source: "builtin" | "api" } | { ok: false; reason: "unavailable" | "offline" };

/** The public holiday service's address; tests point it somewhere else. */
export const holidayApiBase = () => process.env.HOLIDAYS_API_BASE || "https://date.nager.at";

/** Reads the answer of the holiday service: only whole-country public holidays, with a real date and a name. */
export function parseOnline(json: unknown, year: number): HolidayDay[] {
  if (!Array.isArray(json)) return [];
  const seen = new Set<string>();
  const out: HolidayDay[] = [];
  for (const r of json.slice(0, 80)) {
    if (!r || typeof r !== "object") continue;
    const x = r as { date?: unknown; name?: unknown; localName?: unknown; global?: unknown; types?: unknown };
    if (typeof x.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !x.date.startsWith(`${year}-`)) continue;
    if (x.global === false) continue; // a holiday of one region only
    if (Array.isArray(x.types) && x.types.length > 0 && !x.types.includes("Public")) continue;
    const name = String(typeof x.name === "string" && x.name.trim() ? x.name : x.localName ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!name || new Date(`${x.date}T00:00:00Z`).toISOString().slice(0, 10) !== x.date) continue;
    const key = `${x.date}|${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ date: x.date, name });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/** The national holidays of a country for a year: worked out here when the country is built in, otherwise from the public holiday service. */
export async function holidaysFor(country: string, year: number, fetchImpl: typeof fetch = fetch): Promise<HolidayList> {
  const own = BUILT_IN[country];
  if (own) return { ok: true, days: own(year), source: "builtin" };
  try {
    const r = await fetchImpl(`${holidayApiBase()}/api/v3/PublicHolidays/${year}/${country}`, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
    if (r.status === 404 || r.status === 204) return { ok: false, reason: "unavailable" };
    if (!r.ok) return { ok: false, reason: "offline" };
    const days = parseOnline(await r.json().catch(() => null), year);
    return days.length ? { ok: true, days, source: "api" } : { ok: false, reason: "unavailable" };
  } catch {
    return { ok: false, reason: "offline" };
  }
}
