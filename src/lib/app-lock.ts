/**
 * App lock: a PIN asked when the app opens (and when you come back after being away) on this device.
 * It is a convenience lock for a phone someone picks up, not account security: the PIN is kept on this device only,
 * as a salted hash, never as the digits. Pure helpers here; the screen is in components/layout/AppLockGate.
 */
export type PinLength = 4 | 6;
export type LockAfter = 0 | 1 | 5 | 15;
export type LockSetting = { v: 1; salt: string; hash: string; len: PinLength; after: LockAfter };

export const LOCK_KEY = "app-lock"; // localStorage: the setting, this device only
export const FAILS_KEY = "app-lock-fails"; // localStorage: wrong tries and the wait
export const OPEN_KEY = "app-lock-open"; // sessionStorage: this tab or app session was unlocked
export const AWAY_KEY = "app-lock-away"; // sessionStorage: when the app was last left
export const LOCK_EVENT = "app-lock-change";
export const MAX_FAILS = 10; // this many wrong PINs signs you out

export const AFTER_CHOICES: { id: LockAfter; label: string }[] = [
  { id: 0, label: "Right away" }, { id: 1, label: "After 1 minute" }, { id: 5, label: "After 5 minutes" }, { id: 15, label: "After 15 minutes" },
];
export const isAfter = (v: unknown): v is LockAfter => AFTER_CHOICES.some((a) => a.id === v);

export const isPin = (v: unknown, len: PinLength): v is string => typeof v === "string" && new RegExp(`^\\d{${len}}$`).test(v);

/** Lock again on return? away = milliseconds since the app was left (null: it was never left in this session). */
export function shouldLock(away: number | null, after: LockAfter): boolean {
  if (away === null || !Number.isFinite(away)) return false;
  return after === 0 ? true : away >= after * 60_000;
}

/** Seconds to wait after this many wrong PINs in a row: none for four, then 30, 60, 120, 240, 480. */
export function lockoutSeconds(fails: number): number {
  if (fails < 5) return 0;
  return 30 * 2 ** Math.min(fails - 5, 4);
}

const toHex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
export function randomSalt(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return toHex(b.buffer);
}
export async function hashPin(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 100_000, hash: "SHA-256" }, key, 256);
  return toHex(bits);
}
export async function makeLock(pin: string, len: PinLength, after: LockAfter): Promise<LockSetting> {
  const salt = randomSalt();
  return { v: 1, salt, hash: await hashPin(pin, salt), len, after };
}
export async function pinMatches(setting: LockSetting, pin: string): Promise<boolean> {
  if (!isPin(pin, setting.len)) return false;
  return (await hashPin(pin, setting.salt)) === setting.hash;
}

export function readLock(): LockSetting | null {
  try {
    const raw = window.localStorage.getItem(LOCK_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<LockSetting>;
    if (s.v !== 1 || typeof s.salt !== "string" || typeof s.hash !== "string" || (s.len !== 4 && s.len !== 6) || !isAfter(s.after)) return null;
    return { v: 1, salt: s.salt, hash: s.hash, len: s.len, after: s.after };
  } catch { return null; }
}
const tell = () => { try { window.dispatchEvent(new Event(LOCK_EVENT)); } catch { /* nothing to tell */ } };
export function saveLock(s: LockSetting) {
  try { window.localStorage.setItem(LOCK_KEY, JSON.stringify(s)); window.sessionStorage.setItem(OPEN_KEY, "1"); window.localStorage.removeItem(FAILS_KEY); } catch { /* storage blocked */ }
  tell();
}
export function clearLock() {
  try { window.localStorage.removeItem(LOCK_KEY); window.localStorage.removeItem(FAILS_KEY); window.sessionStorage.removeItem(OPEN_KEY); window.sessionStorage.removeItem(AWAY_KEY); } catch { /* storage blocked */ }
  tell();
}

export type Fails = { count: number; until: number };
export function readFails(): Fails {
  try {
    const f = JSON.parse(window.localStorage.getItem(FAILS_KEY) || "null") as Partial<Fails> | null;
    return { count: Number.isInteger(f?.count) && (f!.count as number) > 0 ? (f!.count as number) : 0, until: Number.isFinite(f?.until) ? (f!.until as number) : 0 };
  } catch { return { count: 0, until: 0 }; }
}
export function writeFails(f: Fails) { try { if (f.count > 0) window.localStorage.setItem(FAILS_KEY, JSON.stringify(f)); else window.localStorage.removeItem(FAILS_KEY); } catch { /* storage blocked */ } }
