import { DEFAULT_APP_NAME } from "@/lib/brand-default";
import { sharedCostText, type SharedCostNote } from "@/lib/personal/shared-costs";
/**
 * The words of every phone alert. Two styles: "details" names the trip, flight, subscription or person with a date or
 * time; "private" is the old generic wording. Neither ever carries an amount, a card or document number or a confirmation code.
 */
import type { PushDetail } from "@/lib/push-prefs";

/** Every alert is sent under the brand name; this is the wording used only when none is set. */
const APP_TITLE = DEFAULT_APP_NAME;

export const PUSH_TEXT = {
  invite: { title: APP_TITLE, body: "You have a new sharing invite." },
  accepted: { title: APP_TITLE, body: "Your sharing invite was answered." },
  shared: { title: APP_TITLE, body: "Something new was shared with you." },
  unshared: { title: APP_TITLE, body: "A partner changed what they share with you." },
  ended: { title: APP_TITLE, body: "A sharing pairing has ended." },
  view: { title: APP_TITLE, body: "A partner opened something you shared." },
  subscription: { title: APP_TITLE, body: "A subscription payment is coming up." },
  iptv: { title: APP_TITLE, body: "Some IPTV clients are about to expire." },
  sharedCost: { title: APP_TITLE, body: "You have an update about your shared costs." },
  iptvPending: { title: APP_TITLE, body: "Some IPTV payments are still pending." },
  iptvClient: { title: APP_TITLE, body: "Your TV subscription is about to end." },
  trip: { title: APP_TITLE, body: "A trip is coming up. Open the app to check your plans." },
  flight: { title: APP_TITLE, body: "A flight on your trip changed. Open the app to check it." },
  flightTomorrow: { title: APP_TITLE, body: "You have a flight tomorrow. Open the app to check it." },
  checklist: { title: APP_TITLE, body: "Your trip checklist still has things to tick. Open the app to finish it." },
  entryCard: { title: APP_TITLE, body: "Your Aruba re-entry card is not done yet. Open the app to fill it in." },
  afterTrip: { title: APP_TITLE, body: "A trip has ended. Open the app to add your last receipts." },
  reminder: { title: APP_TITLE, body: "You have a reminder. Open the app to see it." },
  document: { title: APP_TITLE, body: "A document is about to expire. Open the app to check it." },
  utility: { title: APP_TITLE, body: "Time to add your utility bills for this month." },
  billEmail: { title: APP_TITLE, body: "A new utility bill arrived by email." },
  budget: { title: APP_TITLE, body: "A reminder about your monthly budget." },
  gambling: { title: APP_TITLE, body: "A reminder about your gambling limit. Open the app to check it." },
  recap: { title: APP_TITLE, body: "Your monthly recap is ready." },
  priceDrop: { title: APP_TITLE, body: "A price you watch dropped. Open the app to see it." },
  householdList: { title: APP_TITLE, body: "Something was added to the shared list." },
  leave: { title: APP_TITLE, body: "There is news about vacation or sick leave. Open the app to see it." },
  fixedYearly: { title: APP_TITLE, body: "A yearly bill is coming up. Open the app to check it." },
  fixedMonthly: { title: APP_TITLE, body: "A payment is due tomorrow. Open the app to check it." },
  support: { title: APP_TITLE, body: "A new support request arrived." },
  badge: { title: APP_TITLE, body: "You earned a new badge." },
  accountRequest: { title: APP_TITLE, body: "A new account request arrived." },
  test: { title: APP_TITLE, body: "Alerts are working on this device." },
} as const;
export type PushKind = keyof typeof PUSH_TEXT;

/** The facts a message may use. Everything is optional: with nothing to say, the generic wording is used. */
export type PushData = {
  by?: string;
  item?: string;
  itemKind?: string;
  subscriptions?: { name: string; due: string }[];
  /** whole days until the date in `due` / `start` / `expiry` (negative: days ago) */
  days?: number;
  count?: number;
  date?: string;
  trip?: string;
  flight?: { number: string; from: string | null; to: string | null; time: string | null };
  label?: string;
  subject?: string;
  sharedCost?: SharedCostNote;
};

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-17" -> "Nov 17" (and the year when it is not this year's, given `today`). */
export function shortDate(iso: string | undefined, today?: string): string {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const base = `${MON[Number(m[2]) - 1]} ${Number(m[3])}`;
  return today && today.slice(0, 4) !== m[1] ? `${base}, ${m[1]}` : base;
}
/** "2026-11-17T09:45" -> "9:45 AM" */
export function clockText(local: string | null | undefined): string {
  const m = local?.match(/T(\d{2}):(\d{2})/);
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}
const inDays = (d: number) => (d <= 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`);
const itemPhrase = (kind: string | undefined, item: string) => (kind === "loyalty_card" ? `the loyalty card ${item}` : `the trip ${item}`);
const route = (f: NonNullable<PushData["flight"]>) => (f.from && f.to ? `${f.from} to ${f.to}` : f.from ? `from ${f.from}` : "");

/** The detailed wording, or null when there is not enough to be specific (then the generic wording is used). */
function detailed(kind: PushKind, d: PushData, today?: string): string | null {
  const by = clean(d.by, 40);
  const item = clean(d.item, 60);
  switch (kind) {
    case "reminder": return item ? `Reminder: ${item}` : null;
    case "invite": return by ? `${by} invited you to share.` : null;
    case "accepted": return by ? `${by} accepted your invite.` : null;
    case "shared": return by && item ? `${by} shared ${itemPhrase(d.itemKind, item)} with you.` : by ? `${by} shared something with you.` : null;
    case "unshared": return by && item ? `${by} stopped sharing ${itemPhrase(d.itemKind, item)}.` : by ? `${by} stopped sharing something with you.` : null;
    case "ended": return by ? `${by} ended sharing with you.` : null;
    case "view": return by && item ? `${by} opened ${item}.` : by ? `${by} opened something you shared.` : null;
    case "subscription": {
      const list = (d.subscriptions ?? []).filter((s) => clean(s.name, 40));
      if (!list.length) return null;
      const first = list[0];
      const when = d.days != null ? `${inDays(d.days)}${first.due ? ` (${shortDate(first.due, today)})` : ""}` : first.due ? `on ${shortDate(first.due, today)}` : "soon";
      return list.length === 1 ? `${clean(first.name, 40)} is due ${when}.` : `${clean(first.name, 40)} is due ${when}, and ${list.length - 1} more soon.`;
    }
    case "iptvPending": { const n = d.count ?? 0; return n < 1 ? null : `${n} IPTV payment${n === 1 ? " is" : "s are"} still pending.`; }
    case "sharedCost": return d.sharedCost ? sharedCostText({ ...d.sharedCost, name: clean(d.sharedCost.name, 40) || "Your partner" }) : null;
    case "iptv": {
      const n = d.count ?? 0;
      if (n < 1) return null;
      if (d.days != null) return `${n} IPTV client${n === 1 ? "" : "s"} ${d.days <= 0 ? `end${n === 1 ? "s" : ""} today` : `end${n === 1 ? "s" : ""} in ${d.days} day${d.days === 1 ? "" : "s"}`}.${d.date && n > 1 ? ` First: ${shortDate(d.date, today)}.` : ""}`;
      return `${n} IPTV client${n === 1 ? "" : "s"} expire${n === 1 ? "s" : ""} within 15 days.${d.date ? ` First: ${shortDate(d.date, today)}.` : ""}`;
    }
    case "iptvClient": {
      const plan = clean(d.item, 40);
      if (!plan || d.days == null) return null;
      const who = clean(d.by, 60) || "your provider";
      const when = d.days <= 0 ? "ends today" : `ends in ${d.days} day${d.days === 1 ? "" : "s"}`;
      return `Your ${plan} TV subscription ${when}${d.date ? ` (${shortDate(d.date, today)})` : ""}. Message ${who} to renew.`;
    }
    case "trip": {
      const name = clean(d.trip, 60);
      if (!name || d.days == null) return null;
      const f = d.flight;
      const flight = f ? ` Flight ${f.number} leaves${f.from ? ` ${f.from}` : ""}${f.time ? ` at ${f.time}` : ""}.` : "";
      return `${name} starts ${inDays(d.days)}${d.date ? ` (${shortDate(d.date, today)})` : ""}.${flight || (d.days >= 2 ? " Check your documents." : "")}`;
    }
    case "flightTomorrow": {
      const f = d.flight;
      return f ? `Flight tomorrow: ${f.number}${route(f) ? ` ${route(f)}` : ""}${f.time ? `, ${f.time}` : ""}.` : null;
    }
    case "checklist": {
      const name = clean(d.trip, 60);
      const n = d.count ?? 0;
      if (!name || n < 1) return null;
      const when = d.days === 1 ? " You leave tomorrow." : d.days != null && d.days > 1 ? ` You leave in ${d.days} days.` : "";
      return `${name}: ${n} thing${n === 1 ? "" : "s"} not ticked yet.${when} Open your checklist to finish.`;
    }
    case "entryCard": {
      const name = clean(d.trip, 60);
      if (!name) return null;
      const when = d.days === 1 ? "You fly tomorrow." : d.days != null && d.days > 1 ? `You fly in ${d.days} days.` : "";
      return `${name}: your Aruba re-entry card is not done yet. ${when} It takes about 3 minutes.`.replace(/\s+/g, " ");
    }
    case "afterTrip": return clean(d.trip, 60) ? `${clean(d.trip, 60)} ended. Add your last receipts.` : null;
    case "document": {
      const label = clean(d.label, 30).toLowerCase();
      if (!label || d.days == null) return null;
      const n = d.days;
      const when = n < 0 ? `expired ${-n} day${n === -1 ? "" : "s"} ago` : n === 0 ? "expires today" : n < 90 ? `expires in ${n} day${n === 1 ? "" : "s"}` : `expires in about ${Math.round(n / 30.4)} months`;
      return `Your ${label} ${when}${d.date ? ` (${shortDate(d.date, today)})` : ""}.`;
    }
    case "utility": {
      const names = clean(d.item, 80);
      return names ? `Add this month's bills: ${names}.` : null;
    }
    case "billEmail": {
      const co = clean(d.item, 40);
      if (!co) return null;
      const month = clean(d.label, 20);
      return `New ${co} bill${month ? ` for ${month}` : ""}${d.date ? `, due ${shortDate(d.date, today)}` : ""}.`;
    }
    case "budget": return d.item === "over" ? "You are over this month's budget." : d.item === "full" ? "You have used all of this month's budget." : d.item === "near" ? "You have used most of this month's budget." : d.item === "newperiod" ? "Your new budget period starts tomorrow." : null;
    case "recap": {
      const month = clean(d.label, 20);
      if (!month) return null;
      return `Your ${month} recap is ready.${d.item === "under" ? " You finished under budget." : d.item === "over" ? " You went over budget." : ""}`;
    }
    case "leave": return ({ requested: "A request for time off is waiting for your answer.", approved: "A request for time off was approved.", declined: "Your request for time off was declined.", edited: "A request for time off was changed and is waiting for your answer.", retracted: "Approved time off was retracted.", move_requested: "A request to move approved time off is waiting for your answer.", moved: "Approved time off was moved to other days.", sick_reported: "Someone reported sick. Open the app to confirm it.", sick_confirmed: "Sick leave was confirmed." } as Record<string, string>)[d.item ?? ""] ?? null;
    case "householdList": { const who = clean(d.item, 40); return who ? `${who} added to the shared list.` : null; }
    case "priceDrop": {
      const n = d.count ?? 0;
      const item = clean(d.item, 60), store = clean(d.label, 40);
      if (n === 1 && item && store) return `${item} is cheaper at ${store} now.`;
      return n > 1 ? `${n} prices you watch dropped. Open the app to see them.` : null;
    }
    case "gambling": return d.item === "over" ? "You are over your gambling limit this month." : d.item === "near" ? "You have used 80% of your gambling limit this month." : null;
    case "fixedYearly": {
      const name = clean(d.item, 40);
      if (!name || d.days == null) return null;
      return `${name} is due ${inDays(d.days)}${d.date ? ` (${shortDate(d.date, today)})` : ""}.`;
    }
    case "fixedMonthly": {
      const name = clean(d.item, 40);
      if (!name) return null;
      const more = (d.count ?? 1) - 1;
      return `${name} is due tomorrow${d.date ? ` (${shortDate(d.date, today)})` : ""}${more > 0 ? `, and ${more} more` : ""}.`;
    }
    case "support": {
      const subject = clean(d.subject, 60);
      return by ? `Support request from ${by}${subject ? `: “${subject}”` : ""}.` : subject ? `Support request: “${subject}”.` : null;
    }
    case "badge": {
      const name = clean(d.item, 20);
      if (!name) return null;
      const n = d.count ?? 0;
      return `New badge: ${name}.${n > 0 ? ` You have shared ${n.toLocaleString("en-US")} price${n === 1 ? "" : "s"}.` : ""} Thank you.`;
    }
    case "accountRequest": {
      const ref = clean(d.item, 40);
      return by ? `Account request from ${by}.${ref ? ` Recommended by ${ref}.` : ""}` : null;
    }
    default: return null; // flight status and the test alert keep their fixed wording
  }
}

export function pushMessage(kind: PushKind, data: PushData | undefined, detail: PushDetail, today?: string): { title: string; body: string } {
  const generic = PUSH_TEXT[kind];
  if (detail === "private" || !data) return { title: generic.title, body: generic.body };
  const body = detailed(kind, data, today);
  return { title: generic.title, body: body ?? generic.body };
}
