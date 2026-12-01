import {
  addMonths, breakdown, breakdownText, computeExpiry, renewedExpiry, urgencyOf, groupClients, dueForReminder, renewalMessage, contactUrl,
  normalizeMac, cleanUrl, validateSubscription, validateCustomer, blankSubscription, cleanCustomerView, daysLabel, isDay, providerLabel, clientRenewalMessage, noticeStep, noticeKey, dueNotices,
} from "../src/lib/iptv";
import { pushMessage } from "../src/lib/push-text";

let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

eq("jan31+1", addMonths("2026-01-31", 1), "2026-02-28");
eq("leap", addMonths("2024-01-31", 1), "2024-02-29");
eq("year wrap", addMonths("2026-12-15", 1), "2027-01-15");
eq("36", addMonths("2024-02-29", 36), "2027-02-28");
eq("expiry", computeExpiry("2026-01-14", "yearly"), "2027-01-14");
eq("renew early", renewedExpiry("2026-11-14", "2026-11-10", "monthly"), "2026-12-14");
eq("renew lapsed", renewedExpiry("2026-10-01", "2026-11-10", "yearly"), "2027-11-10");
eq("breakdown", breakdown("2027-02-20", "2026-11-09"), { years: 0, months: 3, days: 11, expired: false });
eq("breakdown years", breakdownText("2029-11-09", "2026-11-09"), "3 years, 0 months, 0 days");
eq("breakdown singular", breakdownText("2026-12-10", "2026-11-09"), "0 years, 1 month, 1 day");
eq("breakdown month end", breakdown("2026-03-01", "2026-01-31"), { years: 0, months: 1, days: 1, expired: false });
eq("expired text", breakdownText("2026-11-07", "2026-11-09"), "Ended 2 days ago");
eq("urgency", [-1, 0, 7, 8, 15, 16].map(urgencyOf), ["expired", "now", "now", "soon", "soon", "ok"]);
eq("days label", [daysLabel(-2), daysLabel(0), daysLabel(1), daysLabel(9)], ["Expired 2 days ago", "Ends today", "1 day left", "9 days left"]);

const list = [
  { id: "a", client_name: "Z", expire_date: "2026-11-20", reminded_for: null },
  { id: "b", client_name: "B", expire_date: "2026-11-05", reminded_for: null },
  { id: "c", client_name: "C", expire_date: "2026-12-30", reminded_for: null },
  { id: "d", client_name: "D", expire_date: "2026-11-12", reminded_for: "2026-11-12" },
  { id: "e", client_name: "E", expire_date: "2026-11-24", reminded_for: null },
];
const g = groupClients(list, "2026-11-09");
eq("contact now", g.contactNow.map((c) => c.id), ["b", "d"]);
eq("soon", g.soon.map((c) => c.id), ["a", "e"]);
eq("later", g.later.map((c) => c.id), ["c"]);
eq("reminder skips already reminded", dueForReminder(list, "2026-11-09").map((c) => c.id), ["a", "b", "e"]);

const one = renewalMessage("Maria Lopez", [{ plan: "Basic", expire_date: "2026-11-14" }], "2026-11-09");
eq("one subscription message", one.startsWith("Hi Maria, your Basic TV service ends in 5 days (2026-11-14)."), true);
eq("past message", renewalMessage("Carlos", [{ plan: "Premium", expire_date: "2026-11-01" }], "2026-11-09").includes("ended on 2026-11-01"), true);
const two = renewalMessage("Carlos Rojas", [{ plan: "Basic", model: "Firestick", expire_date: "2026-11-27" }, { plan: "Premium", model: "MAG 524", expire_date: "2026-11-07" }], "2026-11-09");
eq("several ending are listed soonest first", two.includes("Premium · MAG 524 ended on 2026-11-07; Basic · Firestick ends in 18 days"), true);
const ofMany = renewalMessage("Carlos", [{ plan: "Premium", model: "MAG 524", expire_date: "2026-11-07" }], "2026-11-09", "", 3);
eq("only the ending one is named when there are more", ofMany.includes("your Premium · MAG 524 TV subscription ended on 2026-11-07"), true);
eq("whatsapp", contactUrl("+297 555 0142", "hi")?.startsWith("https://wa.me/2975550142?text=hi"), true);
eq("00 prefix", contactUrl("00297 555 0142", "hi")?.startsWith("https://wa.me/2975550142"), true);
eq("email", contactUrl("a@b.co", "hi")?.startsWith("mailto:a@b.co?subject="), true);
eq("bad contact", [contactUrl("", "x"), contactUrl("abc", "x"), contactUrl("a@b", "x")], [null, null, null]);

eq("mac", [normalizeMac("00-1a-79-4c-2e-91"), normalizeMac("001A794C2E91"), normalizeMac(""), normalizeMac("zz:1a"), normalizeMac("00:1A:79")], ["00:1A:79:4C:2E:91", "00:1A:79:4C:2E:91", "", null, null]);
eq("url", [cleanUrl("https://a.tv"), cleanUrl("javascript:x"), cleanUrl(" ")], ["https://a.tv", null, ""]);
eq("isDay", [isDay("2026-02-30"), isDay("2026-02-28"), isDay(5)], [false, true, false]);

const base = { ...blankSubscription("2026-01-14"), plan: "Basic", frequency: "yearly" };
const v = validateSubscription(base);
eq("valid", v.ok && v.value.expire_date, "2027-01-14");
eq("no plan", validateSubscription({ ...base, plan: "" }).ok, false);
eq("bad mac", validateSubscription({ ...base, mac: "123" }).ok, false);
eq("bad portal", validateSubscription({ ...base, portal: "ftp://x" }).ok, false);
eq("bad donation", validateSubscription({ ...base, donation: "J17 <b>" }).ok, false);
eq("donation reference kept", (() => { const r = validateSubscription({ ...base, donation: " J17454B8498X " }); return r.ok && r.value.donation; })(), "J17454B8498X");
eq("donation empty", (() => { const r = validateSubscription(base); return r.ok && r.value.donation; })(), null);
eq("expiry before start", validateSubscription({ ...base, expire_date: "2025-01-01" }).ok, false);
eq("custom expiry", (() => { const r = validateSubscription({ ...base, expire_date: "2026-06-01" }); return r.ok && r.value.expire_date; })(), "2026-06-01");
eq("customer", (() => { const r = validateCustomer({ name: " Maria  Lopez ", contact: " +297 1 " }); return r.ok && r.value; })(), { name: "Maria Lopez", contact: "+297 1" });
eq("customer no name", validateCustomer({ name: " ", contact: "" }).ok, false);

const raw = { first_name: "Carlos", owner_name: "Patrick", mac: "00:11", subscriptions: [
  { plan: "Basic", model: "Firestick", frequency: "monthly", date_subscribed: "2026-01-01", expire_date: "2026-11-27", mac: "x", history: [{ renewed_on: "2026-10-27", frequency: "monthly", expires_after: "2026-11-27", secret: 1 }] },
  { plan: "Premium", frequency: "yearly", date_subscribed: "2025-11-07", expire_date: "2026-11-07", history: [] },
  { nope: true },
] };
const cv = cleanCustomerView(raw)!;
eq("view top-level fields", Object.keys(cv).sort(), ["first_name", "owner_contact", "owner_name", "subscriptions"]);
eq("view sub fields", Object.keys(cv.subscriptions[0]).sort(), ["date_subscribed", "expire_date", "frequency", "history", "mac", "model", "plan", "portal"]);
eq("view sorted soonest first, junk dropped", cv.subscriptions.map((x) => x.plan), ["Premium", "Basic"]);
eq("view history whitelist", Object.keys(cv.subscriptions[1].history[0]).sort(), ["expires_after", "frequency", "renewed_on"]);
eq("view bad", cleanCustomerView({ subscriptions: [{ plan: "x", expire_date: "nope" }] }), null);
const withBox = cleanCustomerView({ first_name: "M", owner_name: "Aruba TV Plus", subscriptions: [
  { plan: "Basic", expire_date: "2027-01-10", mac: "00:1A:79:4C:2E:91", portal: "http://portal.example.com/c/", history: [] },
  { plan: "Plus", expire_date: "2027-02-10", mac: 5, portal: "javascript:alert(1)", history: [] },
  { plan: "Old", expire_date: "2027-03-10", history: [] },
] });
eq("box: mac and portal kept", [withBox?.subscriptions[0].mac, withBox?.subscriptions[0].portal], ["00:1A:79:4C:2E:91", "http://portal.example.com/c/"]);
eq("box: junk mac and unsafe portal dropped", [withBox?.subscriptions[1].mac, withBox?.subscriptions[1].portal], [null, null]);
eq("box: missing fields are null", [withBox?.subscriptions[2].mac, withBox?.subscriptions[2].portal], [null, null]);
eq("label with company", providerLabel("Aruba TV Plus"), "From Aruba TV Plus");
eq("label without company", providerLabel(""), "From your provider");
eq("label default owner", providerLabel("your provider"), "From your provider");
eq("renew message with company", clientRenewalMessage("Aruba TV Plus", "Basic"), "Hi Aruba TV Plus, I would like to renew my Basic TV subscription.");
eq("renew message without company", clientRenewalMessage("your provider", "Basic"), "Hi, I would like to renew my Basic TV subscription.");
eq("steps: far away", noticeStep(6), null);
eq("steps: 5 to 3 days", [noticeStep(5), noticeStep(4), noticeStep(3)], [5, 5, 5]);
eq("steps: 2 and 1 days", [noticeStep(2), noticeStep(1)], [2, 2]);
eq("steps: the day, or a missed run", [noticeStep(0), noticeStep(-1)], [0, 0]);
eq("steps: long ended is not reminded", noticeStep(-2), null);
const nt = [
  { id: "a", expire_date: "2026-12-06" }, // 5 days
  { id: "b", expire_date: "2026-12-03", reminded_steps: ["2026-12-03:2"] }, // 2 days, already sent
  { id: "c", expire_date: "2026-12-01", reminded_steps: ["2026-11-01:0"] }, // today, only an older date was sent
  { id: "d", expire_date: "2026-12-20" },
  { id: "e", expire_date: "2026-11-20" },
];
eq("notices due", dueNotices(nt, "2026-12-01").map((n) => `${n.item.id}:${n.step}:${n.days}`), ["a:5:5", "c:0:0"]);
eq("notice key", noticeKey("2026-12-06", 5), "2026-12-06:5");
const pm = (k: "iptv" | "iptvClient", d: Parameters<typeof pushMessage>[1], det: "details" | "private" = "details") => pushMessage(k, d, det, "2026-12-01").body;
eq("admin text 5 days", pm("iptv", { count: 2, days: 5, date: "2026-12-06" }), "2 IPTV clients end in 5 days. First: Dec 6.");
eq("admin text 1 client 2 days", pm("iptv", { count: 1, days: 2, date: "2026-12-03" }), "1 IPTV client ends in 2 days.");
eq("admin text today", pm("iptv", { count: 1, days: 0, date: "2026-12-01" }), "1 IPTV client ends today.");
eq("admin text 15 days unchanged", pm("iptv", { count: 3, date: "2026-12-10" }), "3 IPTV clients expire within 15 days. First: Dec 10.");
eq("client text company", pm("iptvClient", { item: "Basic", by: "Aruba TV Plus", days: 5, date: "2026-12-06" }), "Your Basic TV subscription ends in 5 days (Dec 6). Message Aruba TV Plus to renew.");
eq("client text no company, today", pm("iptvClient", { item: "Basic", by: "", days: 0, date: "2026-12-01" }), "Your Basic TV subscription ends today (Dec 1). Message your provider to renew.");
eq("client text private", pm("iptvClient", { item: "Basic", days: 2 }, "private"), "Your TV subscription is about to end.");
console.log(fail ? `${fail} FAILED` : "iptv: all checks passed");
process.exit(fail ? 1 : 0);
