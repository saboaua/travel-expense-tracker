/** Free people keep one personal trip going at a time; Pro has no limit. Finished trips do not count. */
export const FREE_TRIPS = 1;

export type TripCap = { limit: number | null; active: number; full: boolean };

export function tripsStatus(pro: boolean, active: number): TripCap {
  const n = Math.max(0, Math.floor(active || 0));
  return pro ? { limit: null, active: n, full: false } : { limit: FREE_TRIPS, active: n, full: n >= FREE_TRIPS };
}
