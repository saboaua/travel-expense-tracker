"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { DEFAULT_DISPLAY, DISPLAY_COLS, DISPLAY_COLS_BASE, DISPLAY_EVENT, DISPLAY_KEY, readDisplay, toProfileRow, toProfileRowBase, type DisplayPrefs } from "@/lib/display-prefs";

const stored = (): DisplayPrefs | null => { try { const t = localStorage.getItem(DISPLAY_KEY); return t ? readDisplay(JSON.parse(t)) : null; } catch { return null; } };
const keep = (p: DisplayPrefs) => { try { localStorage.setItem(DISPLAY_KEY, JSON.stringify(p)); } catch { /* storage blocked: the profile still has it */ } };

let asked = false;
/** The dashboard choices. The first render is the default (so the server and the browser agree); then the saved copy on this device, then the profile. */
export function useDisplayPrefs(): DisplayPrefs {
  const [prefs, setPrefs] = useState<DisplayPrefs>(DEFAULT_DISPLAY);
  useEffect(() => {
    const local = stored();
    if (local) setPrefs(local);
    const on = (e: Event) => setPrefs((e as CustomEvent<DisplayPrefs>).detail);
    window.addEventListener(DISPLAY_EVENT, on);
    if (!asked) {
      asked = true;
      (async () => {
        try {
          const supabase = createClient();
          const { data: { session } } = await supabase.auth.getSession();
          if (!session) { asked = false; return; }
          let r = await supabase.from("profiles").select(DISPLAY_COLS).eq("id", session.user.id).maybeSingle();
          let old = false;
          if (r.error && /column|schema cache/i.test(r.error.message)) { old = true; r = (await supabase.from("profiles").select(DISPLAY_COLS_BASE).eq("id", session.user.id).maybeSingle()) as unknown as typeof r; }
          if (r.error || !r.data) return; // not set up yet: the defaults stay
          const p = readDisplay(r.data);
          if (old) p.holidayStyle = stored()?.holidayStyle ?? p.holidayStyle; // the database cannot hold it yet: this device remembers
          keep(p);
          window.dispatchEvent(new CustomEvent(DISPLAY_EVENT, { detail: p }));
        } catch { asked = false; }
      })();
    }
    return () => window.removeEventListener(DISPLAY_EVENT, on);
  }, []);
  return prefs;
}

/** Saves a choice to the profile and tells every card on the page. Returns an error sentence, or null. */
export async function saveDisplayPrefs(next: DisplayPrefs): Promise<string | null> {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return "Sign in again to save this.";
  let r = await supabase.from("profiles").update(toProfileRow(next)).eq("id", session.user.id);
  // Without the newer column the card style is kept on this device only; everything else still saves
  if (r.error && /holiday_card_style|schema cache/i.test(r.error.message)) r = await supabase.from("profiles").update(toProfileRowBase(next)).eq("id", session.user.id);
  if (r.error) return /column|schema cache/i.test(r.error.message) ? "This is not set up yet. Run supabase/migration_display_prefs.sql in the Supabase SQL Editor." : "Could not save. Check your connection and try again.";
  keep(next); window.dispatchEvent(new CustomEvent(DISPLAY_EVENT, { detail: next }));
  return null;
}
