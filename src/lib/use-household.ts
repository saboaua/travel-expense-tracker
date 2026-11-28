import { useCachedQuery } from "@/lib/use-cached-query";
import { readState, type State } from "@/lib/personal/household";

export const householdKey = (uid: string) => `${uid}:household`;

/** Your household: who is in it, invites waiting for you, whether it is active. Before the migration is run there is simply none. */
export function useHousehold() {
  return useCachedQuery<State>(householdKey, async (sb) => {
    const r = await sb.rpc("household_state");
    return { data: readState(r.error ? null : r.data), error: null };
  }, []);
}

/** The words for what the database says went wrong. */
export function householdError(message: string | undefined): string {
  const m = message ?? "";
  if (/pro_needed/.test(m)) return "Sharing needs Pro. The owner's Pro covers the household.";
  if (/household_full/.test(m)) return "A household has room for 5 people.";
  if (/bad_email/.test(m)) return "Enter a valid email address.";
  if (/own_email/.test(m)) return "That is your own email address.";
  if (/already_in_household/.test(m)) return "You are already in a household. Leave it first.";
  if (/no_invite/.test(m)) return "That invite is no longer there.";
  if (/function|schema cache|does not exist/i.test(m)) return "Household is not set up yet. Run supabase/migration_household.sql in the Supabase SQL Editor, then reload this page.";
  return "Could not do that. Try again.";
}
