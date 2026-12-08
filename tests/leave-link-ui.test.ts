import assert from "node:assert/strict";
import {
  BACKUP_LENGTH, classifyFailure, cleanBackup, cleanCode, codeBoxes, currentBox, detectPlatform, formatBackup, formatSetupKey, installKey, INSTALL_STEPS,
  isBackupComplete, isCodeComplete, isLinkTab, linkStatus, readFlag, screenFor, shortLink, shouldOfferInstall, tabOf, triesLeftText, waLink, waMessage, writeFlag,
} from "../src/lib/leave/link-ui";

// code input
assert.equal(cleanCode("482 913"), "482913", "spaces from an authenticator app are dropped");
assert.equal(cleanCode("48a2-9x13999"), "482913", "only digits, at most six");
assert.equal(cleanCode(""), "");
assert.equal(isCodeComplete("482913"), true);
assert.equal(isCodeComplete("48291"), false);
assert.deepEqual(codeBoxes("48"), ["4", "8", "", "", "", ""]);
assert.equal(codeBoxes("").length, 6);
assert.equal(currentBox(""), 0);
assert.equal(currentBox("482"), 3);
assert.equal(currentBox("482913"), 5, "a full code keeps the cursor on the last box");
assert.equal(cleanBackup("4f8k 2qxm"), "4F8K2QXM");
assert.equal(cleanBackup("4F8K-2QXM-9999"), "4F8K2QXM", "at most 8");
assert.equal(formatBackup("4f8k2qxm"), "4F8K-2QXM");
assert.equal(formatBackup("4f8"), "4F8");
assert.equal(isBackupComplete("4F8K-2QXM"), true);
assert.equal(isBackupComplete("4F8K-2QX"), false);
assert.equal(BACKUP_LENGTH, 8);
assert.equal(formatSetupKey("k7qw3xn2pd4rhv6m"), "K7QW 3XN2 PD4R HV6M");
assert.equal(formatSetupKey("K7QW 3XN2-PD4R HV6M"), "K7QW 3XN2 PD4R HV6M", "already grouped keys stay the same");
assert.equal(triesLeftText(3), "3 tries left");
assert.equal(triesLeftText(1), "1 try left");
assert.equal(triesLeftText(0), "0 tries left");
assert.equal(triesLeftText(null), null);

// what an answer means
assert.deepEqual(classifyFailure(401, { error: "bad_code", attemptsLeft: 2 }), { kind: "wrong", attemptsLeft: 2 });
assert.deepEqual(classifyFailure(400, null), { kind: "wrong", attemptsLeft: null });
assert.deepEqual(classifyFailure(423, {}), { kind: "locked", attemptsLeft: 0 });
assert.equal(classifyFailure(401, { locked: true }).kind, "locked", "a locked flag wins over a plain wrong code");
assert.equal(classifyFailure(403, { error: "locked" }).kind, "locked");
assert.equal(classifyFailure(429, {}).kind, "throttled");
assert.equal(classifyFailure(404, {}).kind, "gone");
assert.equal(classifyFailure(410, {}).kind, "gone");
assert.equal(classifyFailure(0, undefined).kind, "network");
assert.equal(classifyFailure(500, {}).kind, "error");
assert.equal(classifyFailure(401, { attemptsLeft: -3 }).attemptsLeft, 0, "never a negative count");
assert.equal(classifyFailure(401, { attemptsLeft: "x" }).attemptsLeft, null);

// the screen
assert.equal(screenFor({ step: null, backupCodes: null, throttled: false, failed: false }), "loading");
assert.equal(screenFor({ step: "setup", backupCodes: null, throttled: false, failed: false }), "setup");
assert.equal(screenFor({ step: "code", backupCodes: null, throttled: false, failed: false }), "code");
assert.equal(screenFor({ step: "locked", backupCodes: null, throttled: false, failed: false }), "locked");
assert.equal(screenFor({ step: "ready", backupCodes: null, throttled: false, failed: false }), "ready");
assert.equal(screenFor({ step: "ready", backupCodes: ["A"], throttled: false, failed: false }), "backup", "the one-time backup codes come before the page");
assert.equal(screenFor({ step: "setup", backupCodes: [], throttled: false, failed: false }), "setup", "no codes to show: no backup screen");
assert.equal(screenFor({ step: "code", backupCodes: null, throttled: true, failed: false }), "throttled");
assert.equal(screenFor({ step: "gone", backupCodes: ["A"], throttled: true, failed: false }), "gone", "a gone link shows nothing else");
assert.equal(screenFor({ step: null, backupCodes: null, throttled: false, failed: true }), "error");

// tabs
assert.equal(tabOf("#timeoff"), "timeoff");
assert.equal(tabOf("Approvals"), "approvals");
assert.equal(tabOf("manage"), "overview", "there is no Manage tab on a link page");
assert.equal(tabOf(null), "overview");
assert.equal(isLinkTab("help"), true);
assert.equal(isLinkTab("team"), false);

// install hint
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
assert.equal(detectPlatform(IPHONE), "ios");
assert.equal(detectPlatform(ANDROID), "android");
assert.equal(detectPlatform(MAC), "other");
assert.equal(detectPlatform(MAC, 5), "ios", "an iPad posing as a Mac has a touch screen");
assert.equal(detectPlatform(""), "other");
assert.equal(INSTALL_STEPS.ios.length, 3);
assert.match(INSTALL_STEPS.ios[0].title, /Share/);
assert.match(INSTALL_STEPS.android[1].title, /Add to Home screen/);
assert.equal(shouldOfferInstall({ platform: "ios", standalone: false, seen: false }), true);
assert.equal(shouldOfferInstall({ platform: "android", standalone: false, seen: true }), false, "once only");
assert.equal(shouldOfferInstall({ platform: "ios", standalone: true, seen: false }), false, "already on the home screen");
assert.equal(shouldOfferInstall({ platform: "other", standalone: false, seen: false }), false, "not on a computer");
assert.equal(installKey("9f3a1c7e4b2dc27e11"), "leave-link-install-9f3a1c7e", "the whole token is never stored");
const mem = new Map<string, string>();
const good = () => ({ getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) });
assert.equal(readFlag("k", good), false);
writeFlag("k", good);
assert.equal(readFlag("k", good), true);
const throwing = () => { throw new Error("blocked"); };
assert.equal(readFlag("k", throwing), false, "blocked storage reads as not seen");
assert.doesNotThrow(() => writeFlag("k", throwing), "blocked storage never breaks the page");
assert.doesNotThrow(() => writeFlag("k", () => ({ getItem: () => null, setItem: () => { throw new Error("quota"); } })));
assert.equal(readFlag("k", () => null), false);

// owner chips
assert.deepEqual(linkStatus("unopened"), { state: "unopened", label: "Link not opened", tone: "warn" });
assert.deepEqual(linkStatus("active"), { state: "active", label: "Code set up", tone: "good" });
assert.deepEqual(linkStatus("locked"), { state: "locked", label: "Locked", tone: "bad" });
assert.equal(linkStatus(null).state, "unopened");
assert.equal(linkStatus("whatever").state, "unopened");

// link text and WhatsApp
assert.equal(shortLink("https://vifolio.app/l/9f3a1c7e4b2d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5c27e"), "vifolio.app/l/9f3a1c7e4b2d…c27e");
assert.equal(shortLink("https://x.test/l/abc"), "x.test/l/abc");
assert.equal(shortLink("not a link"), "not a link");
const msg = waMessage({ firstName: "Shaira", org: "Caribbean Dive Co", link: "https://x.test/l/abc" });
assert.match(msg, /^Hi Shaira, /);
assert.ok(msg.includes("Caribbean Dive Co") && msg.includes("https://x.test/l/abc"));
assert.ok(!waMessage({ firstName: " ", org: "A", link: "L" }).startsWith("Hi"), "no name: no greeting");
const wa = waLink(msg);
assert.ok(wa.startsWith("https://wa.me/?text="), "no number: WhatsApp asks who to send to");
assert.equal(decodeURIComponent(wa.slice("https://wa.me/?text=".length)), msg, "the whole message survives encoding");
assert.ok(waLink("hi", "+297 555 0142").startsWith("https://wa.me/2975550142?text=hi"));
assert.ok(waLink("hi", "12").startsWith("https://wa.me/?text="), "a too short number is ignored");
assert.ok(!waLink("a b&c=d?e").includes(" "), "nothing breaks the address");
console.log("leave link ui ok");
