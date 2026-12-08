import { base32Decode, base32Encode } from "../src/lib/leave/link/base32";
import { decryptToken, encryptToken, hashToken, isTokenShape, newToken, safeEqual, decrypt, encrypt } from "../src/lib/leave/link/crypto";
import { hotp, newTotpSecret, otpauthUri, totpAt, verifyTotp, stepAt } from "../src/lib/leave/link/totp";
import { hashBackup, looksLikeBackup, newBackupCodes, normalizeBackup } from "../src/lib/leave/link/backup";
import { cookieName, cookieOptions, hashSession, isSessionValue, newSessionValue, sessionExpired, SESSION_MS } from "../src/lib/leave/link/session";
import { afterWrongCode, linkStateOf, linkStep } from "../src/lib/leave/link/state";
import { decisionEmail, retractEmail } from "../src/lib/leave/link/email";

let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

// base32 (RFC 4648 vectors)
const enc = (s: string) => base32Encode(new TextEncoder().encode(s));
eq("b32 f", enc("f"), "MY"); eq("b32 fo", enc("fo"), "MZXQ"); eq("b32 foobar", enc("foobar"), "MZXW6YTBOI");
eq("b32 decode", new TextDecoder().decode(base32Decode("mzxw 6ytb-oi====")!), "foobar");
eq("b32 bad char", base32Decode("MZ1"), null);
const rnd = crypto.getRandomValues(new Uint8Array(20));
eq("b32 round trip", Array.from(base32Decode(base32Encode(rnd))!), Array.from(rnd));

// RFC 6238 appendix B (SHA-1, secret "12345678901234567890", 8 digits)
const key = new TextEncoder().encode("12345678901234567890");
for (const [t, code] of [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]] as const) eq(`rfc6238 T=${t}`, totpAt(key, t * 1000, 8), code);
// RFC 4226 appendix D
eq("hotp 0", hotp(key, 0), "755224"); eq("hotp 9", hotp(key, 9), "520489");

// verify: window +-1, replay, wrong
const sec = base32Encode(key);
const T = 1111111109 * 1000; // step 37037036
const six = totpAt(key, T);
eq("six digit code", six, "081804");
eq("current step", verifyTotp(sec, six, T), stepAt(T));
eq("spaces ok", verifyTotp(sec, "081 804", T), stepAt(T));
eq("one step late ok", verifyTotp(sec, six, T + 30_000), stepAt(T));
eq("one step early ok", verifyTotp(sec, six, T - 30_000), stepAt(T));
eq("two steps late refused", verifyTotp(sec, six, T + 60_000), null);
eq("replay refused", verifyTotp(sec, six, T, stepAt(T)), null);
eq("older than last used refused", verifyTotp(sec, six, T, stepAt(T) + 1), null);
eq("next code after last used accepted", verifyTotp(sec, totpAt(key, T + 30_000), T + 30_000, stepAt(T)), stepAt(T) + 1);
eq("wrong code", verifyTotp(sec, "000000", T), null);
eq("not digits", verifyTotp(sec, "12345a", T), null);
eq("bad secret", verifyTotp("1!", six, T), null);
eq("new secret is 32 base32 chars", /^[A-Z2-7]{32}$/.test(newTotpSecret()), true);
const uri = otpauthUri("ABC", "a@b.co", "Caribbean Dive");
eq("otpauth", uri, "otpauth://totp/Caribbean%20Dive:a%40b.co?secret=ABC&issuer=Caribbean%20Dive&algorithm=SHA1&digits=6&period=30");

// token + crypto
const tok = newToken();
eq("token is 64 hex", /^[0-9a-f]{64}$/.test(tok), true); eq("tokens differ", tok === newToken(), false);
eq("shape ok", isTokenShape(tok), true); eq("shape short", isTokenShape("abc"), false); eq("shape non-hex", isTokenShape("z".repeat(40)), false); eq("shape non-string", isTokenShape(5), false);
eq("hash is sha-256 hex, case blind", hashToken(tok.toUpperCase()), hashToken(tok)); eq("hash differs from token", hashToken(tok) === tok, false);
eq("hash known", hashToken("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
const secret = "service-role-key-for-tests";
const e1 = encryptToken(tok, secret);
eq("decrypts", decryptToken(e1, secret), tok);
eq("fresh iv every time", e1 === encryptToken(tok, secret), false);
eq("not plain", e1.includes(tok), false);
eq("other key refused", decryptToken(e1, "another"), null);
const parts = e1.split("."); parts[2] = parts[2].slice(0, -2) + (parts[2].endsWith("AA") ? "BB" : "AA");
eq("tampered refused", decryptToken(parts.join("."), secret), null);
eq("garbage refused", decryptToken("nonsense", secret), null);
eq("purposes are separate keys", decrypt(encrypt("x", secret, "totp"), secret, "token"), null);
eq("safeEqual same", safeEqual("abc", "abc"), true); eq("safeEqual differs", safeEqual("abc", "abd"), false); eq("safeEqual length", safeEqual("abc", "abcd"), false);

// backup codes
const codes = newBackupCodes();
eq("8 codes", codes.length, 8); eq("unique", new Set(codes).size, 8);
eq("format", codes.every((c) => /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(c)), true);
eq("typing is forgiving", hashBackup(codes[0].toLowerCase().replace("-", " ")), hashBackup(codes[0]));
eq("hash not the code", hashBackup(codes[0]).includes(normalizeBackup(codes[0])), false);
eq("different codes differ", hashBackup(codes[0]) === hashBackup(codes[1]), false);
eq("looks like", looksLikeBackup(codes[0]), true); eq("six digits is not a backup", looksLikeBackup("123456"), false);

// session
const sv = newSessionValue();
eq("session value shape", isSessionValue(sv), true); eq("bad session value", isSessionValue("short"), false);
eq("session hash is not the value", hashSession(sv) === sv, false);
eq("cookie per link", cookieName(tok) === cookieName(newToken()), false); eq("cookie name hides token", cookieName(tok).includes(tok.slice(0, 8)), false);
const co = cookieOptions(0);
eq("cookie flags", [co.httpOnly, co.secure, co.sameSite, co.path, co.maxAge], [true, true, "strict", "/", 14 * 86400]);
eq("idle 14 days", [sessionExpired(0, SESSION_MS - 1), sessionExpired(0, SESSION_MS + 1)], [false, true]);

// state machine and lockout
eq("gone", linkStep({ exists: false, confirmed: true, locked: false, hasSession: true }), "gone");
eq("locked beats session", linkStep({ exists: true, confirmed: true, locked: true, hasSession: true }), "locked");
eq("setup", linkStep({ exists: true, confirmed: false, locked: false, hasSession: false }), "setup");
eq("code", linkStep({ exists: true, confirmed: true, locked: false, hasSession: false }), "code");
eq("ready", linkStep({ exists: true, confirmed: true, locked: false, hasSession: true }), "ready");
eq("lockout counts", [0, 1, 2, 3, 4].map((n) => afterWrongCode(n)), [{ failed: 1, locked: false, left: 4 }, { failed: 2, locked: false, left: 3 }, { failed: 3, locked: false, left: 2 }, { failed: 4, locked: false, left: 1 }, { failed: 5, locked: true, left: 0 }]);
eq("link state", [linkStateOf({ confirmed: false, locked: false }), linkStateOf({ confirmed: true, locked: false }), linkStateOf({ confirmed: true, locked: true })], ["unopened", "active", "locked"]);

// emails
const mail = decisionEmail({ approved: true, org: "Caribbean <Dive>", firstName: "Shaira", dates: "Mon 28 Dec to Wed 30 Dec", days: 3, by: "Marisol", note: "Enjoy!", url: "https://x.test/l/abc", app: "Vifolio" });
eq("approved subject", mail.subject, "Your time off was approved");
eq("approved text", ["Status: Approved", "Dates: Mon 28 Dec to Wed 30 Dec", "Days: 3 working days", "Answered by: Marisol", "Note from Marisol: Enjoy!", "Open my page: https://x.test/l/abc"].every((l) => mail.text.includes(l)), true);
eq("html escaped", mail.html.includes("Caribbean &lt;Dive&gt;") && !mail.html.includes("<Dive>"), true);
const no = decisionEmail({ approved: false, org: "A", firstName: null, dates: "d", days: 0.5, by: null, note: null, url: "u", app: "a" });
eq("declined", [no.subject, no.text.includes("Status: Declined"), no.text.includes("0.5 working days"), no.text.includes("Note")], ["About your time off request", true, true, false]);
const rt = retractEmail({ org: "Caribbean <Dive>", firstName: "Shaira", dates: "Mon 28 Dec to Wed 30 Dec", days: 3, by: "Marisol", url: "https://x.test/l/abc", app: "Vifolio" });
eq("retract subject", rt.subject, "Your approved time off was retracted");
eq("retract text", ["Hi Shaira, Marisol retracted your approved time off.", "Status: Retracted", "Dates: Mon 28 Dec to Wed 30 Dec", "Days given back: 3 working days", "Retracted by: Marisol", "Open my page: https://x.test/l/abc"].every((l) => rt.text.includes(l)), true);
eq("retract html escaped", rt.html.includes("Caribbean &lt;Dive&gt;") && !rt.html.includes("<Dive>"), true);
const rt2 = retractEmail({ org: "A", firstName: null, dates: "d", days: 1, by: null, url: "u", app: "a" });
eq("retract without a name", [rt2.text.includes("Hi, HR retracted"), rt2.text.includes("Retracted by")], [true, false]);

console.log(fail ? `${fail} FAILED` : "leave-link: all checks passed");
process.exit(fail ? 1 : 0);
