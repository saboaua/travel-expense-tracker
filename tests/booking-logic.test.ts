import { bookableTypes, confirmMessage, dayText, declineMessage, initialsOf, monthCells, publicMessage, settingsFrom, slotsPerDay, slugify, trackingUrl, validateRequest, validateSettings, BOOKING_DEFAULTS } from "../src/lib/jobs/booking";
import { jobsMessage } from "../src/lib/jobs/jobs";
let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

eq("link name from a business name", [slugify("Cool Breeze A/C & Co."), slugify("Café Ñandú"), slugify("AB"), slugify("  --  ")], ["cool-breeze-a-c-co", "cafe-nandu", "", ""]);
eq("link name is cut at 40 without a trailing dash", slugify("a".repeat(39) + " bbbb").length <= 40 && !slugify("a".repeat(39) + " bbbb").endsWith("-"), true);

const ok = { ...BOOKING_DEFAULTS, enabled: true, slug: "cool-breeze" };
eq("good settings pass", validateSettings(ok), null);
eq("on without a link name", validateSettings({ ...ok, slug: "" })?.includes("link name"), true);
eq("no working day", validateSettings({ ...ok, work_days: [] })?.includes("at least one day"), true);
eq("closing before opening", validateSettings({ ...ok, open_time: "16:00", close_time: "08:00" })?.includes("before"), true);
eq("visit longer than the day", validateSettings({ ...ok, open_time: "08:00", close_time: "09:00", slot_minutes: 120 })?.includes("longer"), true);
eq("note too long", validateSettings({ ...ok, intro: "x".repeat(301) })?.includes("300"), true);

eq("times per day", [slotsPerDay(ok), slotsPerDay({ open_time: "08:00", close_time: "16:00", slot_minutes: 60 }), slotsPerDay({ open_time: "08:00", close_time: "09:00", slot_minutes: 120 }), slotsPerDay({ open_time: "08:00", close_time: "12:00", slot_minutes: 90 })], [4, 8, 0, 2]);
eq("settings from a database row", settingsFrom({ enabled: true, slug: "x-y-z", work_days: [3, 1], open_time: "07:30:00", close_time: "17:00:00", slot_minutes: 60, capacity: 2, min_notice_days: 0, horizon_days: 30, kinds: ["repair"], intro: null }),
  { enabled: true, slug: "x-y-z", work_days: [1, 3], open_time: "07:30", close_time: "17:00", slot_minutes: 60, capacity: 2, min_notice_days: 0, horizon_days: 30, kinds: ["repair"], intro: "" });
eq("no row gives the defaults", settingsFrom(null), BOOKING_DEFAULTS);

eq("types offered: all when none chosen", bookableTypes("ac", []).map((t) => t.id), ["install", "repair", "service"]);
eq("types offered: only the chosen ones", bookableTypes("ac", ["repair", "gone"]).map((t) => t.id), ["repair"]);
eq("types offered: after a change of trade none match, so all", bookableTypes("pool", ["install"]).map((t) => t.id), ["service", "repair", "equipment"]);
eq("types offered: no trade, none", bookableTypes(null, []), []);

const req = { name: "Maria", phone: "+297 555 0101", email: "", address: "Wayaca 12", notes: "", kind: "install", day: "2026-12-20", time: "10:00" };
eq("a good request", validateRequest(req), null);
eq("request needs each part", [validateRequest({ ...req, kind: "" }), validateRequest({ ...req, day: "" }), validateRequest({ ...req, name: " " }), validateRequest({ ...req, phone: "12" }), validateRequest({ ...req, email: "nope" }), validateRequest({ ...req, address: "" }), validateRequest({ ...req, notes: "x".repeat(501) })].map((m) => !!m), [true, true, true, true, true, true, true]);
eq("an email is optional but checked", validateRequest({ ...req, email: "m@x.com" }), null);

eq("the client's words for each code", ["slot_taken", "busy", "not_found", "rate_limited", "whatever"].map((c) => publicMessage(c).length > 10), [true, true, true, true, true]);
eq("owner words for the new codes", [jobsMessage("plan_feature"), jobsMessage("slug_taken"), jobsMessage("bad_slug"), jobsMessage("bad_hours")], ["The booking link is part of Business Pro.", "That link name is taken. Try another.", "Use 3 to 40 letters, numbers or dashes for the link name.", "Opening time has to be before closing time."]);

const link = trackingUrl("https://app.example/", "a".repeat(32));
eq("tracking link", link, `https://app.example/book/t/${"a".repeat(32)}`);
eq("confirm message has the time and the link", confirmMessage({ client: "Maria Croes", business: "Cool Breeze", typeLabel: "Install", dateText: "Dec 20", time: "10:00", link }), `Hello Maria, this is Cool Breeze. Your install is confirmed for Dec 20 at 10:00. See it or change it here: ${link}`);
eq("decline message points to the page", declineMessage({ client: "Maria", business: "Cool Breeze", link }).endsWith(link), true);

eq("december 2026 grid starts on a Tuesday", [monthCells(2026, 11).slice(0, 3), monthCells(2026, 11).length], [[null, "2026-12-01", "2026-12-02"], 32]);
eq("a month starting Monday has no blanks", monthCells(2026, 5)[0], "2026-06-01");
eq("day text", [dayText("2026-12-20"), dayText("2026-12-20", false)], ["Sunday, December 20", "Sun, Dec 20"]);
eq("initials", [initialsOf("Cool Breeze AC"), initialsOf("  "), initialsOf("solo")], ["CB", "?", "S"]);

if (fail) process.exit(1);
console.log("booking logic ok");
