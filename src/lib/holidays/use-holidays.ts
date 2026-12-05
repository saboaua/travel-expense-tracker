"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { BUILT_IN } from "@/lib/holidays/rules";
import type { Holiday } from "@/lib/holidays/card";
import { todayISO } from "@/lib/utils";

export type HolidayRow = Holiday & { id: string; source: string };
export const DEFAULT_COUNTRY = "AW";

export type HolidayState = {
  loading: boolean; setup: boolean; country: string; rows: HolidayRow[]; today: string; reload: () => Promise<void>;
};

/**
 * The person's own national holidays. A country that is worked out in the app (Aruba) fills this year and next year by itself
 * the first time, so the card needs no setup.
 */
export function useHolidays(): HolidayState {
  const [today] = useState(() => todayISO());
  const [loading, setLoading] = useState(true);
  const [setup, setSetup] = useState(false);
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [rows, setRows] = useState<HolidayRow[]>([]);
  const seeded = useRef(false);

  const reload = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user.id;
      const [st, list] = await Promise.all([
        supabase.from("holiday_settings").select("country").maybeSingle(),
        supabase.from("holidays").select("id, holiday_date, name, source").gte("holiday_date", `${today.slice(0, 4)}-01-01`).order("holiday_date", { ascending: true }).limit(600),
      ]);
      if (list.error) { setSetup(true); setLoading(false); return; }
      setSetup(false);
      const c = (st.data as { country?: string } | null)?.country ?? DEFAULT_COUNTRY;
      setCountry(c);
      let data = ((list.data ?? []) as { id: string; holiday_date: string; name: string; source: string }[]).map((r) => ({ id: r.id, date: r.holiday_date, name: r.name, source: r.source }));
      // A built-in country gets this year and next year the first time they are missing
      const own = BUILT_IN[c];
      if (own && uid && !seeded.current) {
        seeded.current = true;
        const y = Number(today.slice(0, 4));
        const missing = [y, y + 1].filter((yr) => !data.some((r) => r.date.startsWith(`${yr}-`)));
        if (missing.length) {
          const add = missing.flatMap((yr) => own(yr)).map((d) => ({ user_id: uid, holiday_date: d.date, name: d.name, country: c, source: "builtin" }));
          const ins = await supabase.from("holidays").upsert(add, { onConflict: "user_id,holiday_date,name", ignoreDuplicates: true });
          if (!ins.error) {
            const again = await supabase.from("holidays").select("id, holiday_date, name, source").gte("holiday_date", `${today.slice(0, 4)}-01-01`).order("holiday_date", { ascending: true }).limit(600);
            data = ((again.data ?? []) as { id: string; holiday_date: string; name: string; source: string }[]).map((r) => ({ id: r.id, date: r.holiday_date, name: r.name, source: r.source }));
          }
        }
      }
      setRows(data);
    } catch { /* offline: the card stays as it was */ }
    setLoading(false);
  }, [today]);
  useEffect(() => { void reload(); }, [reload]);
  return { loading, setup, country, rows, today, reload };
}
