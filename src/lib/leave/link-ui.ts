/**
 * Pure helpers for the leave link pages (the employee page at /l/<token>) and the owner's link actions.
 * No React, no fetch, no browser globals unless passed in, so they are unit-tested (tests/leave-link-ui.test.ts).
 */

/* ---------- the 6-digit code and the backup codes ---------- */

export const CODE_LENGTH = 6;
export const BACKUP_LENGTH = 8;

/** Whatever was typed or pasted, as the digits of a code: "482 913" -> "482913". At most 6 digits. */
export const cleanCode = (raw: string): string => raw.replace(/\D/g, "").slice(0, CODE_LENGTH);
export const isCodeComplete = (v: string): boolean => /^\d{6}$/.test(v);
/** The 6 boxes: a digit for each one typed, "" for the rest. */
export const codeBoxes = (v: string): string[] => Array.from({ length: CODE_LENGTH }, (_, i) => v[i] ?? "");
/** The box that waits for the next digit (the last one when the code is full). */
export const currentBox = (v: string): number => Math.min(v.length, CODE_LENGTH - 1);

/** A backup code as typed or pasted: letters and digits only, capitals, 8 at most ("4f8k 2qxm" -> "4F8K2QXM"). */
export const cleanBackup = (raw: string): string => raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, BACKUP_LENGTH);
/** The shape backup codes are shown in: "4F8K-2QXM". */
export const formatBackup = (raw: string): string => { const v = cleanBackup(raw); return v.length > 4 ? `${v.slice(0, 4)}-${v.slice(4)}` : v; };
export const isBackupComplete = (v: string): boolean => cleanBackup(v).length === BACKUP_LENGTH;

/** The setup key in groups of four so it is easy to type: "k7qw3xn2pd4rhv6m" -> "K7QW 3XN2 PD4R HV6M". */
export const formatSetupKey = (secret: string): string => (secret.replace(/[\s-]/g, "").toUpperCase().match(/.{1,4}/g) ?? []).join(" ");

/** "3 tries left", "1 try left"; null when nothing is known. */
export const triesLeftText = (n: number | null | undefined): string | null => (n == null || n < 0 ? null : `${n} ${n === 1 ? "try" : "tries"} left`);

/* ---------- what an answer from the code endpoints means ---------- */

export type CodeFailureKind = "wrong" | "locked" | "throttled" | "gone" | "network" | "error";
export type CodeFailure = { kind: CodeFailureKind; attemptsLeft: number | null };

/** Sorts a failed answer into what the page should do: try again, locked, pause, gone. `status` 0 means the request never arrived. */
export function classifyFailure(status: number, body: unknown): CodeFailure {
  const b = (body && typeof body === "object" ? body : {}) as { error?: unknown; attemptsLeft?: unknown; locked?: unknown };
  const left = typeof b.attemptsLeft === "number" && Number.isFinite(b.attemptsLeft) ? Math.max(0, Math.floor(b.attemptsLeft)) : null;
  if (status === 0) return { kind: "network", attemptsLeft: null };
  if (status === 429) return { kind: "throttled", attemptsLeft: null };
  if (status === 423 || b.locked === true || b.error === "locked") return { kind: "locked", attemptsLeft: 0 };
  if (status === 404 || status === 410) return { kind: "gone", attemptsLeft: null };
  if (status === 400 || status === 401 || status === 403) return { kind: "wrong", attemptsLeft: left };
  return { kind: "error", attemptsLeft: null };
}

/* ---------- which screen the link page shows ---------- */

export type LinkStep = "setup" | "code" | "locked" | "ready" | "gone";
export type LinkScreen = "loading" | "setup" | "backup" | "code" | "locked" | "ready" | "gone" | "throttled" | "error";

export const isLinkStep = (v: unknown): v is LinkStep => v === "setup" || v === "code" || v === "locked" || v === "ready" || v === "gone";

/**
 * One place that decides the screen. The backup codes are shown right after the code is set up and before anything else,
 * because they are shown only once; a pause (too many tries from this phone) beats everything but a gone link.
 */
export function screenFor(x: { step: LinkStep | null; backupCodes: readonly string[] | null; throttled: boolean; failed: boolean }): LinkScreen {
  if (x.step === "gone") return "gone";
  if (x.throttled) return "throttled";
  if (x.backupCodes && x.backupCodes.length > 0) return "backup";
  if (x.failed) return "error";
  return x.step ?? "loading";
}

/* ---------- the four tabs ---------- */

export const LINK_TABS = ["overview", "timeoff", "approvals", "help"] as const;
export type LinkTab = (typeof LINK_TABS)[number];
export const isLinkTab = (v: unknown): v is LinkTab => typeof v === "string" && (LINK_TABS as readonly string[]).includes(v);
/** A tab from a "#timeoff" style hash or any string; anything else opens Overview. */
export const tabOf = (v: string | null | undefined): LinkTab => { const t = (v ?? "").replace(/^#/, "").toLowerCase(); return isLinkTab(t) ? t : "overview"; };

/* ---------- Add to Home Screen ---------- */

export type Platform = "ios" | "android" | "other";

/** iPhone and iPad (an iPad can pose as a Mac: it then has a touch screen) are "ios"; Android phones "android"; the rest "other". */
export function detectPlatform(ua: string, maxTouchPoints = 0): Platform {
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) return "ios";
  return "other";
}

export type InstallStep = { title: string; detail?: string; /** Shown in the picture tile instead of an icon */ word?: string };
export const INSTALL_STEPS: Record<Exclude<Platform, "other">, InstallStep[]> = {
  ios: [
    { title: "1. Tap Share", detail: "The square with an arrow, at the bottom of Safari." },
    { title: "2. Scroll and tap Add to Home Screen" },
    { title: "3. Tap Add", detail: "Your time off page now opens like an app.", word: "Add" },
  ],
  android: [
    { title: "1. Tap the menu", detail: "Three dots at the top right of Chrome." },
    { title: "2. Tap Add to Home screen" },
    { title: "3. Tap Add", detail: "Your time off page now opens like an app.", word: "Add" },
  ],
};

/** Offer the popup on a phone, once, and never when the page already runs from the home screen. */
export const shouldOfferInstall = (x: { platform: Platform; standalone: boolean; seen: boolean }): boolean => x.platform !== "other" && !x.standalone && !x.seen;

/** localStorage can throw (private mode, blocked storage): every read and write goes through these. */
type Store = Pick<Storage, "getItem" | "setItem">;
export function readFlag(key: string, store: () => Store | null): boolean {
  try { return store()?.getItem(key) === "1"; } catch { return false; }
}
export function writeFlag(key: string, store: () => Store | null): void {
  try { store()?.setItem(key, "1"); } catch { /* the popup may show again next time; that is fine */ }
}
/** The key for one link, so two links in one browser keep their own answer. Only the start of the token is used. */
export const installKey = (token: string): string => `leave-link-install-${token.slice(0, 8)}`;

/* ---------- the owner's side: status chips, links, WhatsApp ---------- */

export type LinkState = "unopened" | "active" | "locked";
export type ChipTone = "plain" | "good" | "warn" | "bad";

/** The chip on a link person's row: Link not opened / Code set up / Locked. Anything unknown counts as not opened. */
export function linkStatus(state: string | null | undefined): { state: LinkState; label: string; tone: ChipTone } {
  if (state === "active") return { state: "active", label: "Code set up", tone: "good" };
  if (state === "locked") return { state: "locked", label: "Locked", tone: "bad" };
  return { state: "unopened", label: "Link not opened", tone: "warn" };
}

/** "vifolio.app/l/9f3a1c7e4b2d…c27e" style: the host and the start and end of the link, for showing; the full link is what is copied. */
export function shortLink(link: string): string {
  const m = /^https?:\/\/([^/?#]+)(\/[^?#]*)?/i.exec(link.trim());
  if (!m) return link;
  const path = m[2] ?? "";
  const last = path.split("/").filter(Boolean).pop() ?? "";
  if (last.length <= 18) return `${m[1]}${path}`;
  return `${m[1]}${path.slice(0, path.length - last.length)}${last.slice(0, 12)}…${last.slice(-4)}`;
}

/** The message that goes with the link on WhatsApp. */
export function waMessage(x: { firstName: string; org: string; link: string }): string {
  const hi = x.firstName.trim() ? `Hi ${x.firstName.trim()}, ` : "";
  return `${hi}this is your private page for time off at ${x.org}: ${x.link}\nOpen it on your phone. The first time, you set up a code app. Please do not forward it.`;
}

/** A wa.me link with the message ready. With a phone number it opens that chat, without one WhatsApp asks who to send it to. */
export function waLink(message: string, phone?: string | null): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  const to = digits.length >= 7 && digits.length <= 15 ? digits : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(message)}`;
}
