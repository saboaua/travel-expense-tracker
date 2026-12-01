/**
 * IPTV clients (admin only): dates, status and the message to a client. Pure functions so the rules are tested.
 * Dates are plain days (YYYY-MM-DD); "today" is always passed in, so nothing here reads the clock.
 */

export const FREQUENCIES = [
  { key: "monthly", label: "Monthly", months: 1 },
  { key: "yearly", label: "Yearly", months: 12 },
  { key: "2years", label: "2 years", months: 24 },
  { key: "3years", label: "3 years", months: 36 },
] as const;
export type Frequency = (typeof FREQUENCIES)[number]["key"];
/** The admin is told this many days before a service ends. */
export const REMINDER_DAYS = 15;
/** At or below this many days a client is in "Contact now" (together with the expired ones). */
export const URGENT_DAYS = 7;

export const isFrequency = (v: unknown): v is Frequency => FREQUENCIES.some((f) => f.key === v);
export const monthsOf = (f: Frequency) => FREQUENCIES.find((x) => x.key === f)!.months;
export const frequencyLabel = (f: string) => FREQUENCIES.find((x) => x.key === f)?.label ?? f;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isDay(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = DATE_RE.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
const pad = (n: number) => String(n).padStart(2, "0");
const dim = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

/** Same rule as the database: the day stays, or becomes the last day of a shorter month (Jan 31 + 1 month = Feb 28). */
export function addMonths(day: string, months: number): string {
  const m = DATE_RE.exec(day)!;
  const total = +m[1] * 12 + (+m[2] - 1) + months;
  const y = Math.floor(total / 12);
  const m0 = ((total % 12) + 12) % 12;
  return `${y}-${pad(m0 + 1)}-${pad(Math.min(+m[3], dim(y, m0)))}`;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Date subscribed + frequency */
export const computeExpiry = (subscribed: string, f: Frequency) => addMonths(subscribed, monthsOf(f));
/** A renewal moves the expiry on by one more period, counted from the old expiry (or from today when it had already lapsed). */
export const renewedExpiry = (expire: string, on: string, f: Frequency) => addMonths(expire > on ? expire : on, monthsOf(f));

export const daysLeft = (expire: string, today: string) => daysBetween(today, expire);

/** "0 years, 4 months, 22 days" */
export function breakdown(expire: string, today: string): { years: number; months: number; days: number; expired: boolean } {
  if (expire < today) return { years: 0, months: 0, days: daysBetween(expire, today), expired: true };
  const a = DATE_RE.exec(today)!;
  const b = DATE_RE.exec(expire)!;
  let m = (+b[1] - +a[1]) * 12 + (+b[2] - +a[2]);
  if (addMonths(today, m) > expire) m--;
  return { years: Math.floor(m / 12), months: m % 12, days: daysBetween(addMonths(today, m), expire), expired: false };
}
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
export function breakdownText(expire: string, today: string): string {
  const b = breakdown(expire, today);
  if (b.expired) return b.days === 0 ? "Ended today" : `Ended ${plural(b.days, "day")} ago`;
  return `${plural(b.years, "year")}, ${plural(b.months, "month")}, ${plural(b.days, "day")}`;
}

export type Urgency = "expired" | "now" | "soon" | "ok";
export function urgencyOf(days: number): Urgency {
  if (days < 0) return "expired";
  if (days <= URGENT_DAYS) return "now";
  if (days <= REMINDER_DAYS) return "soon";
  return "ok";
}
export function daysLabel(days: number): string {
  if (days < 0) return `Expired ${plural(-days, "day")} ago`;
  if (days === 0) return "Ends today";
  return `${plural(days, "day")} left`;
}

export type ClientLike = { id: string; client_name?: string; expire_date: string };
export function sortClients<T extends ClientLike>(list: T[]): T[] {
  return [...list].sort((a, b) => a.expire_date.localeCompare(b.expire_date) || (a.client_name ?? "").localeCompare(b.client_name ?? ""));
}
export function groupClients<T extends ClientLike>(list: T[], today: string) {
  const g = { contactNow: [] as T[], soon: [] as T[], later: [] as T[] };
  for (const c of sortClients(list)) {
    const u = urgencyOf(daysLeft(c.expire_date, today));
    (u === "expired" || u === "now" ? g.contactNow : u === "soon" ? g.soon : g.later).push(c);
  }
  return g;
}
export function summary<T extends ClientLike>(list: T[], today: string) {
  const g = groupClients(list, today);
  return { contactNow: g.contactNow.length, soon: g.soon.length, active: list.filter((c) => c.expire_date >= today).length, total: list.length };
}
/** Clients the daily reminder should mention: ending within the notice period and not yet reminded for this expiry. */
export function dueForReminder<T extends ClientLike & { reminded_for?: string | null }>(list: T[], today: string): T[] {
  return list.filter((c) => daysLeft(c.expire_date, today) <= REMINDER_DAYS && c.reminded_for !== c.expire_date);
}

/** Later reminders: the admin and a linked client are told 5 days, 2 days and on the day a subscription ends. */
export const NOTICE_STEPS = [5, 2, 0] as const;
export type NoticeStep = (typeof NOTICE_STEPS)[number];
/** Which step a number of days left belongs to: 3-5 days is the 5-day step, 1-2 days the 2-day step, today (or yesterday, if a run was missed) the end step. Older endings are not reminded. */
export function noticeStep(days: number): NoticeStep | null {
  if (days >= 3 && days <= 5) return 5;
  if (days >= 1 && days <= 2) return 2;
  if (days >= -1 && days <= 0) return 0;
  return null;
}
export const noticeKey = (expire: string, step: NoticeStep) => `${expire}:${step}`;
/** Subscriptions whose step has not been reminded yet for their current expiry date. */
export function dueNotices<T extends ClientLike & { reminded_steps?: string[] | null }>(list: T[], today: string): { item: T; step: NoticeStep; days: number }[] {
  const out: { item: T; step: NoticeStep; days: number }[] = [];
  for (const item of list) {
    const days = daysLeft(item.expire_date, today);
    const step = noticeStep(days);
    if (step === null || (item.reminded_steps ?? []).includes(noticeKey(item.expire_date, step))) continue;
    out.push({ item, step, days });
  }
  return out;
}

/* ---------------- the message to a client ---------------- */

export type EndingSub = { plan: string; model?: string | null; expire_date: string };
const subName = (s: EndingSub) => [s.plan, s.model].filter(Boolean).join(" · ");
/** Mentions only the subscriptions that are ending (or ended); a client with one subscription gets the short form. */
export function renewalMessage(customerName: string, subs: EndingSub[], today: string, owner = "", all = 1): string {
  const first = customerName.trim().split(/\s+/)[0] || "there";
  const when = (s: EndingSub) => {
    const d = daysLeft(s.expire_date, today);
    return d < 0 ? `ended on ${s.expire_date}` : d === 0 ? "ends today" : `ends in ${plural(d, "day")} (${s.expire_date})`;
  };
  const sorted = [...subs].sort((a, b) => a.expire_date.localeCompare(b.expire_date));
  const body = sorted.length === 1 && all <= 1
    ? `your ${sorted[0].plan} TV service ${when(sorted[0])}.`
    : sorted.length === 1
      ? `your ${subName(sorted[0])} TV subscription ${when(sorted[0])}.`
      : `these TV subscriptions are ending: ${sorted.map((s) => `${subName(s)} ${when(s)}`).join("; ")}.`;
  return `Hi ${first}, ${body} Would you like to renew? Reply here and I will take care of it.${owner ? ` ${owner}` : ""}`.trim();
}

/** WhatsApp for a phone number, a mail link for an email, nothing for anything else. */
export function contactUrl(contact: string | null | undefined, text: string, subject = "Your TV service"): string | null {
  const c = (contact || "").trim();
  if (!c) return null;
  if (c.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) ? `mailto:${c}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : null;
  const digits = c.replace(/[^\d]/g, "").replace(/^00/, "");
  return digits.length >= 7 && digits.length <= 15 ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null;
}

/* ---------------- checking what the admin types ---------------- */

/** "00-1a-79-4c-2e-91" or "001A794C2E91" -> "00:1A:79:4C:2E:91"; "" for none; null when it is not a MAC. */
export function normalizeMac(input: string): string | null {
  const t = input.trim();
  if (!t) return "";
  const hex = t.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (hex.length !== 12 || /[^0-9a-fA-F:.\-\s]/.test(t)) return null;
  return hex.match(/.{2}/g)!.join(":");
}
export function cleanUrl(input: string): string | null {
  const t = input.trim();
  if (!t) return "";
  return /^https?:\/\/[^\s]+$/i.test(t) && t.length <= 300 ? t : null;
}

const tidy = (v: string, max: number) => v.replace(/\s+/g, " ").trim().slice(0, max);

/** The person: a name and one way to reach them. */
export function validateCustomer(i: { name: string; contact: string }): { ok: true; value: { name: string; contact: string | null } } | { ok: false; error: string } {
  const name = tidy(i.name, 80);
  if (!name) return { ok: false, error: "Enter the client's name." };
  return { ok: true, value: { name, contact: tidy(i.contact, 120) || null } };
}

/** One subscription (a device with a plan). */
export type SubscriptionInput = {
  plan: string; model: string; order_no: string; donation: string; portal: string; mac: string;
  device_id: string; location: string; date_subscribed: string; frequency: string; expire_date: string; notes: string;
};
export type SubscriptionRow = {
  plan: string; model: string | null; order_no: string | null; donation: string | null; portal: string | null;
  mac: string | null; device_id: string | null; location: string | null; date_subscribed: string; frequency: Frequency; expire_date: string; notes: string | null;
};
export const blankSubscription = (today: string): SubscriptionInput => ({
  plan: "", model: "", order_no: "", donation: "", portal: "", mac: "", device_id: "", location: "",
  date_subscribed: today, frequency: "monthly", expire_date: "", notes: "",
});

export function validateSubscription(i: SubscriptionInput): { ok: true; value: SubscriptionRow } | { ok: false; error: string } {
  const plan = tidy(i.plan, 60);
  if (!plan) return { ok: false, error: "Enter the subscription (the package they bought)." };
  if (!isFrequency(i.frequency)) return { ok: false, error: "Pick how often it renews." };
  if (!isDay(i.date_subscribed)) return { ok: false, error: "Enter the date they subscribed." };
  const mac = normalizeMac(i.mac);
  if (mac === null) return { ok: false, error: "That MAC address does not look right. It has 12 letters and numbers, like 00:1A:79:4C:2E:91." };
  const portal = cleanUrl(i.portal);
  if (portal === null) return { ok: false, error: "The portal must be a web address starting with http:// or https://." };
  // The donation is the payment reference the client gave (like J17454B8498X), kept as typed apart from stray spaces
  const donation = i.donation.replace(/\s+/g, "").slice(0, 40);
  if (donation && !/^[A-Za-z0-9._-]{1,40}$/.test(donation)) return { ok: false, error: "The donation reference can only have letters, numbers, dots, dashes and underscores, like J17454B8498X." };
  const expire = i.expire_date && isDay(i.expire_date) ? i.expire_date : computeExpiry(i.date_subscribed, i.frequency);
  if (expire < i.date_subscribed) return { ok: false, error: "The expire date cannot be before the date they subscribed." };
  const orNull = (v: string, max: number) => tidy(v, max) || null;
  return {
    ok: true,
    value: {
      plan, model: orNull(i.model, 60), order_no: orNull(i.order_no, 40), donation: donation || null, portal: portal || null, mac: mac || null,
      device_id: orNull(i.device_id, 60), location: orNull(i.location, 80), date_subscribed: i.date_subscribed, frequency: i.frequency, expire_date: expire, notes: orNull(i.notes, 500),
    },
  };
}

/* ---------------- what a client is shown (the database returns exactly this) ---------------- */

export type SubView = {
  plan: string; model: string | null; frequency: string; date_subscribed: string; expire_date: string;
  /** the box's MAC and the portal: only in what a signed-in client gets, never on the public share link */
  mac: string | null; portal: string | null;
  history: { renewed_on: string; frequency: string; expires_after: string }[];
};
export type CustomerView = { first_name: string; owner_name: string; owner_contact: string | null; subscriptions: SubView[] };

function cleanSub(raw: unknown): SubView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.plan !== "string" || !isDay(r.expire_date)) return null;
  const hist = Array.isArray(r.history) ? r.history : [];
  return {
    plan: r.plan,
    model: typeof r.model === "string" && r.model ? r.model : null,
    frequency: typeof r.frequency === "string" ? r.frequency : "",
    date_subscribed: isDay(r.date_subscribed) ? r.date_subscribed : "",
    expire_date: r.expire_date,
    mac: typeof r.mac === "string" && r.mac ? r.mac : null,
    portal: typeof r.portal === "string" && /^https?:\/\//i.test(r.portal) ? r.portal : null,
    history: hist
      .filter((h): h is Record<string, unknown> => !!h && typeof h === "object" && isDay((h as Record<string, unknown>).renewed_on))
      .map((h) => ({ renewed_on: h.renewed_on as string, frequency: String(h.frequency ?? ""), expires_after: isDay(h.expires_after) ? (h.expires_after as string) : "" })),
  };
}
export function cleanCustomerView(raw: unknown): CustomerView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const subs = (Array.isArray(r.subscriptions) ? r.subscriptions : []).map(cleanSub).filter((x): x is SubView => !!x);
  if (!subs.length) return null;
  return {
    first_name: typeof r.first_name === "string" ? r.first_name : "",
    owner_name: typeof r.owner_name === "string" ? r.owner_name : "your provider",
    owner_contact: typeof r.owner_contact === "string" && r.owner_contact ? r.owner_contact : null,
    subscriptions: subs.sort((a, b) => a.expire_date.localeCompare(b.expire_date)),
  };
}

/** "From Aruba TV Plus", or "From your provider" when the admin set no company name. */
export const providerLabel = (ownerName: string) => `From ${ownerName || "your provider"}`;

/** The renewal message a client sends: "Hi Aruba TV Plus, ..." or just "Hi, ..." when there is no company name. */
export function clientRenewalMessage(ownerName: string, plan: string): string {
  const to = !ownerName || ownerName === "your provider" ? "Hi," : `Hi ${ownerName},`;
  return `${to} I would like to renew my ${plan} TV subscription.`;
}
