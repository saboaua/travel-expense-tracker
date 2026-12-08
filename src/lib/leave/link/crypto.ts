import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

/** A new link token: 32 random bytes as 64 hex characters (256 bits). */
export const newToken = (): string => randomBytes(32).toString("hex");
/** Shape check only (32 to 64 hex characters); never says whether a token exists. */
export const isTokenShape = (t: unknown): t is string => typeof t === "string" && /^[0-9a-f]{32,64}$/i.test(t);
/** SHA-256 hex of a token / session / backup code, the only form kept for lookups. */
export const sha256Hex = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
export const hashToken = (token: string): string => sha256Hex(token.toLowerCase());

/** Constant-time string compare (false for different lengths without leaking where they differ). */
export function safeEqual(a: string, b: string): boolean {
  const x = createHash("sha256").update(a, "utf8").digest(), y = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(x, y) && a.length === b.length;
}

/** The secret the keys come from: LEAVE_LINK_SECRET, or the service role key so no new setting is needed. */
export function linkSecret(env: Record<string, string | undefined> = process.env): string {
  const s = env.LEAVE_LINK_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("leave link: no secret configured");
  return s;
}

/** AES-256 key by HKDF-SHA256; `purpose` keeps the token key and the code-secret key apart. */
export const deriveKey = (secret: string, purpose: string): Buffer => Buffer.from(hkdfSync("sha256", secret, "vifolio-leave-link", purpose, 32));

const b64 = (b: Buffer) => b.toString("base64url");
/** AES-256-GCM, stored as v1.iv.ciphertext.tag (all base64url). */
export function encrypt(plain: string, secret: string, purpose: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", deriveKey(secret, purpose), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${b64(iv)}.${b64(ct)}.${b64(c.getAuthTag())}`;
}
/** Returns null when the text was changed, is malformed or was made with another key. */
export function decrypt(text: string, secret: string, purpose: string): string | null {
  try {
    const [v, iv, ct, tag] = text.split(".");
    if (v !== "v1" || !iv || !ct || !tag) return null;
    const d = createDecipheriv("aes-256-gcm", deriveKey(secret, purpose), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch { return null; }
}
export const encryptToken = (token: string, secret = linkSecret()) => encrypt(token, secret, "token");
export const decryptToken = (enc: string, secret = linkSecret()) => decrypt(enc, secret, "token");
export const encryptTotp = (base32: string, secret = linkSecret()) => encrypt(base32, secret, "totp");
export const decryptTotp = (enc: string, secret = linkSecret()) => decrypt(enc, secret, "totp");
