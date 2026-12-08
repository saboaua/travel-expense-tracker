import { createHmac, randomBytes } from "node:crypto";
import { base32Decode, base32Encode } from "./base32";
import { safeEqual } from "./crypto";

export const STEP_SECONDS = 30;
export const DIGITS = 6;

/** A new 160-bit secret as base32 (what the person types or scans). */
export const newTotpSecret = (): string => base32Encode(randomBytes(20));

/** RFC 4226 HOTP (HMAC-SHA1). */
export function hotp(key: Uint8Array, counter: number, digits = DIGITS): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", key).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digits).padStart(digits, "0");
}

/** The 30-second step a time falls in. */
export const stepAt = (nowMs: number): number => Math.floor(nowMs / 1000 / STEP_SECONDS);

/** RFC 6238 code for a time (digits default 6; the RFC vectors use 8). */
export function totpAt(key: Uint8Array, nowMs: number, digits = DIGITS): string { return hotp(key, stepAt(nowMs), digits); }

/**
 * Checks a typed code against the steps -1, 0, +1. Returns the matching step (to store as the last used one) or null.
 * A step at or before `lastStep` is refused, so one code works once (replay protection).
 */
export function verifyTotp(secretBase32: string, code: string, nowMs: number, lastStep: number | null = null): number | null {
  const key = base32Decode(secretBase32);
  const typed = code.replace(/\s/g, "");
  if (!key || !/^\d{6}$/.test(typed)) return null;
  const now = stepAt(nowMs);
  let hit: number | null = null;
  for (const s of [now - 1, now, now + 1]) {
    // every step is compared, so the time taken does not show which one matched
    if (safeEqual(hotp(key, s), typed) && hit === null && (lastStep === null || s > lastStep)) hit = s;
  }
  return hit;
}

/** The otpauth:// address an authenticator app reads from the QR code. */
export function otpauthUri(secretBase32: string, account: string, issuer: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}
