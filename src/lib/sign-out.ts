import { releaseDevice } from "@/lib/push-client";
import { createClient } from "@/lib/supabase/client";
import { clearOfflineData } from "@/lib/offline-store";
import { resetAccessCache } from "@/lib/use-access";
import { resetSharingCache } from "@/lib/use-sharing";
import { resetBrandCache } from "@/lib/use-brand";

/** Sign out on this device, the same steps as the Sign out button in the menu. The caller goes to /login. */
export async function signOutEverywhereHere() {
  await releaseDevice(); // this phone stops getting your alerts; signing back in puts them back
  await fetch("/api/auth/logout-event", { method: "POST" }).catch(() => {});
  await clearOfflineData();
  resetAccessCache();
  resetSharingCache();
  resetBrandCache();
  await createClient().auth.signOut();
}
