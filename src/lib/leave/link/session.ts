import { randomBytes } from "node:crypto";
import { hashToken, sha256Hex } from "./crypto";

export const SESSION_DAYS = 14;
export const SESSION_MS = SESSION_DAYS * 86_400_000;

/** One cookie per link, so two links on one phone do not sign each other out. The name carries only a hash prefix. */
export const cookieName = (token: string): string => `ll_${hashToken(token).slice(0, 16)}`;
export const newSessionValue = (): string => randomBytes(32).toString("base64url");
export const hashSession = (value: string): string => sha256Hex(`session:${value}`);
export const isSessionValue = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);

/** Cookie settings: not readable by scripts, https only, same-site (strict: the page is opened from the email or home screen and then uses its own requests). */
export function cookieOptions(now = Date.now()) {
  return { httpOnly: true, secure: true, sameSite: "strict" as const, path: "/", maxAge: SESSION_DAYS * 86_400, expires: new Date(now + SESSION_MS) };
}
/** Idle expiry: a session older than 14 days since its last use is over. */
export const sessionExpired = (lastSeenMs: number, now = Date.now()): boolean => now - lastSeenMs > SESSION_MS;
