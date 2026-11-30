/**
 * Answers to the questions asked in the Telegram chat. Server only, and it runs with the service role, so every query is limited to the
 * linked person's own id. Nothing a person asks is stored or logged; only how many questions they asked today is counted.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { claimOnce, sendPush } from "@/lib/push";
import { withColumnFallback } from "@/lib/columns";
import { loadLimits, whoIs, isLocked } from "@/lib/limits-server";
import { fetchPriceMatches, fetchPrices } from "@/lib/offline-grocery";
import { buildProducts, type Product } from "@/lib/personal/price-compare";
import { lastPaid, cheapest, type WatchOffer } from "@/lib/personal/price-watch";
import { isConfirmed, productKey, searchCommunity, sharingOn } from "@/lib/personal/community";
import { lookupNames, matchCommunity } from "@/lib/personal/product-match";
import { codeOfCountryName, countryForShared } from "@/lib/country";
import { BUDGET_AREAS, billsDueBy, budgetView, pickBudget, readBudget, spentByArea, spentByTypeId } from "@/lib/personal/budget";
import { fetchMonthInputs, fetchPeriodRule } from "@/lib/personal/budget-data";
import { periodFor, periodName } from "@/lib/personal/budget-period";
import { keyOf } from "@/lib/personal/household";
import { findByPrefix, pickProduct, productCallback, type Candidate } from "@/lib/telegram-ask";
import { escapeHtml } from "@/lib/telegram-notify";
import { matchProducts, ONLINE_CURRENCY, staleDays, STORE_IDS, type Answer, type CatalogItem, type StoreId } from "@/lib/store-prices";
import { formatCurrency } from "@/lib/utils";

type Db = SupabaseClient;
export type Button = { text: string; data?: string; url?: string };
export type Reply = { text: string; buttons?: Button[][] };

const site = () => process.env.NEXT_PUBLIC_SITE_URL || "https://vifolio-woad.vercel.app";
const open = (text: string, path: string): Button => ({ text, url: `${site()}${path}` });
const e = escapeHtml;
const fullName = (p: Pick<Product, "name" | "size">) => (p.size ? `${p.name} ${p.size}` : p.name);
const short = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" });
/** The question that asks Shared or Private, and how its item is read back from the message the buttons sit under. */
const ADD_ASK = ["Add ", " to which list?"] as const;
export const itemFromAsk = (text: string | undefined): string | null => (text && text.startsWith(ADD_ASK[0]) && text.endsWith(ADD_ASK[1]) ? text.slice(ADD_ASK[0].length, text.length - ADD_ASK[1].length).trim() || null : null);
const missing = (m: string | undefined) => /does not exist|schema cache|column/i.test(m ?? "");

// ---- the daily limit ----
export type Allowance = { allowed: true } | { allowed: false; reason: "pro" | "limit"; limit?: number };

/** Whether this person may ask now, without counting a question. For a sentence the AI has not read yet: it only counts once it was understood. */
export async function checkQuestion(db: Db, uid: string, today: string): Promise<Allowance> {
  if (await isLocked(db, uid, "telegram_ask", today).catch(() => false)) return { allowed: false, reason: "pro" };
  if ((await whoIs(db, uid)).admin) return { allowed: true };
  const limit = (await loadLimits(db)).pro_telegram_questions;
  const r = await db.from("telegram_ask_usage").select("count").eq("user_id", uid).eq("day", today).maybeSingle();
  if (r.error) return { allowed: true };
  return Number((r.data as { count?: number } | null)?.count ?? 0) < limit ? { allowed: true } : { allowed: false, reason: "limit", limit };
}

/** Free people are held back (Pro feature). Pro people have a number of questions a day; an admin has no limit. A database without the migration means no limit. */
export async function claimQuestion(db: Db, uid: string, today: string): Promise<Allowance> {
  if (await isLocked(db, uid, "telegram_ask", today).catch(() => false)) return { allowed: false, reason: "pro" };
  const who = await whoIs(db, uid);
  if (who.admin) return { allowed: true };
  const limit = (await loadLimits(db)).pro_telegram_questions;
  const r = await db.rpc("claim_telegram_question", { p_user: uid, p_day: today, p_limit: limit });
  if (r.error) return { allowed: true };
  return r.data === true ? { allowed: true } : { allowed: false, reason: "limit", limit };
}

// ---- products and prices ----
async function loadProducts(db: Db, uid: string): Promise<Product[]> {
  const [rows, matches] = await Promise.all([fetchPrices(db, uid), fetchPriceMatches(db, uid)]);
  return buildProducts(rows.data ?? [], matches.data ?? []).products;
}

/** The online shops' lists for one product: only rows whose name holds a word of it, and only ones that are the same by name and size. */
async function onlineOffers(db: Db, uid: string, p: Product): Promise<WatchOffer[]> {
  if (p.currency !== ONLINE_CURRENCY) return [];
  try {
    const word = [...p.name.split(/\s+/)].sort((a, b) => b.length - a.length)[0]?.replace(/[%_,()]/g, "");
    if (!word || word.length < 3) return [];
    const now = Date.now();
    const catalog: CatalogItem[] = [];
    for (const store of STORE_IDS) {
      const { data, error } = await db.from("store_catalog").select("store, item_id, name, size_text, price, url, fetched_at").eq("store", store).ilike("name", `%${word}%`).limit(300);
      if (error) return [];
      for (const r of (data ?? []) as unknown as (Omit<CatalogItem, "price"> & { price: number | string })[]) if (Date.parse(r.fetched_at) >= now - staleDays(r.store as StoreId) * 86400000) catalog.push({ ...r, price: Number(r.price) });
    }
    if (!catalog.length) return [];
    const [answers, prefs] = await Promise.all([
      db.from("grocery_online_matches").select("product_key, store, item_id, same").eq("user_id", uid),
      db.from("grocery_online_prefs").select("stores").eq("user_id", uid).maybeSingle(),
    ]);
    const saved = (prefs.data?.stores as string[] | undefined) ?? STORE_IDS;
    const enabled = STORE_IDS.filter((s) => saved.includes(s));
    const found = matchProducts([{ key: p.key, names: p.names.map((n) => n.name).slice(0, 6).concat(p.name).slice(0, 6) }], catalog, (answers.error ? [] : answers.data ?? []) as Answer[], enabled);
    return (found[p.key] ?? []).filter((m) => m.status === "same" && m.price > 0).map((m) => ({ store: m.storeName, price: m.price, source: "online" as const }));
  } catch { return []; }
}

/** Prices other shoppers shared, only for people who share their own, only ones several people reported, only in the product's currency. */
async function communityOffers(db: Db, uid: string, p: Product): Promise<WatchOffer[]> {
  try {
    if (!(await sharingOn(db, uid))) return [];
    const prof = await db.from("profiles").select("home_country").eq("id", uid).maybeSingle();
    const country = countryForShared(p.currency, codeOfCountryName((prof.data as { home_country?: string | null } | null)?.home_country ?? null));
    const rows = matchCommunity(p, await searchCommunity(db, { keys: [productKey(p)], names: lookupNames([p]) }, country));
    return rows.filter((r) => r.currency === p.currency && Number(r.price) > 0 && isConfirmed(r)).map((r) => ({ store: r.store_name, price: Number(r.price), source: "community" as const }));
  } catch { return []; }
}

export async function productAnswer(db: Db, uid: string, p: Product): Promise<Reply> {
  const fmt = (n: number) => formatCurrency(n, p.currency);
  const seen = new Map<string, string>();
  const offers: WatchOffer[] = [];
  const old: WatchOffer[] = [];
  for (const s of p.stores) {
    if (!(s.latest.price > 0)) continue;
    seen.set(s.store, s.latest.date);
    (s.stale ? old : offers).push({ store: s.store, price: s.latest.price, source: "own" });
  }
  offers.push(...(await onlineOffers(db, uid, p)), ...(await communityOffers(db, uid, p)));
  const best = cheapest(offers);
  const last = lastPaid(p);
  const lines = [`<b>${e(fullName(p))}</b>`];
  if (best) {
    lines.push(`Cheapest: ${e(best.store)}, ${fmt(best.price)}`);
    lines.push(best.source === "online" ? "From the store's online price list." : best.source === "community" ? "Reported by several other shoppers." : `Seen ${short(seen.get(best.store) ?? "")}.`);
  } else if (old.length) {
    const o = cheapest(old)!;
    lines.push(`Your prices for this are old. The lowest was ${fmt(o.price)} at ${e(o.store)}, seen ${short(seen.get(o.store) ?? "")}.`);
  } else lines.push("I have no price for this yet.");
  if (last && (!best || last.price !== best.price || last.store !== best.store)) lines.push(`You last paid ${fmt(last.price)} at ${e(last.store)}.`);
  return { text: lines.join("\n"), buttons: [[open("Open in app", "/personal/groceries/prices"), { text: "Add to list", data: `al:${p.key}`.slice(0, 64) }, open("Watch this price", "/personal/groceries/prices")]] };
}

export async function priceReply(db: Db, uid: string, q: string): Promise<Reply> {
  if (!q) return { text: "Which product? For example /price corona extra" };
  const products = await loadProducts(db, uid);
  const cands: Candidate[] = products.map((p) => ({ key: p.key, text: fullName(p) }));
  const pick = pickProduct(q, cands);
  if (pick.kind === "none") return { text: `I have no price for “${e(q)}” yet. Scan a receipt or add a price in the app and I can answer next time.`, buttons: [[open("Add a price", "/personal/groceries/price-check")]] };
  if (pick.kind === "many") return { text: `Many products match “${e(q)}”. Add more words, for example the size.` };
  if (pick.kind === "choose") return { text: "Which one?", buttons: pick.options.map((c) => [{ text: c.text.slice(0, 60), data: productCallback(c.key) }]) };
  const p = products.find((x) => x.key === pick.c.key);
  return p ? productAnswer(db, uid, p) : { text: "I could not find that product. Try again." };
}

/** The button a person taps to choose between products. */
export async function chosenProductReply(db: Db, uid: string, prefix: string): Promise<Reply> {
  const products = await loadProducts(db, uid);
  const p = findByPrefix(prefix, products);
  return p ? productAnswer(db, uid, p) : { text: "I could not find that product any more. Ask again with /price." };
}

// ---- budget ----
export async function budgetReply(db: Db, uid: string, today: string): Promise<Reply> {
  const { rule } = await fetchPeriodRule(db, uid);
  const period = periodFor(rule, today);
  const month = period.month;
  const res = await db.from("personal_budgets").select("month, amount, currency, limits, alert_at_80").eq("user_id", uid).limit(100);
  if (res.error || !res.data) return { text: "I could not read your budget right now. Try again in a moment." };
  const setting = pickBudget((res.data as Parameters<typeof readBudget>[0][]).map(readBudget), month);
  if (!setting) return { text: "You have not set a monthly budget yet. Set one in the app and I can tell you how much is left.", buttons: [[open("Open Personal", "/personal")]] };
  const inputs = await fetchMonthInputs(db, month, uid, rule.mode === "payday" ? period : undefined);
  const v = budgetView(setting, spentByArea(inputs, setting.currency), today, 0, spentByTypeId(inputs, setting.currency), { period, billsDue: billsDueBy(inputs, setting.currency, period.end) });
  const fmt = (n: number) => formatCurrency(n, v.currency);
  const monthName = periodName(period);
  const lines = [v.over > 0 ? `<b>${fmt(v.over)} over your budget of ${fmt(v.budget)} in ${monthName}</b>` : `<b>${fmt(v.left)} left of ${fmt(v.budget)} in ${monthName}</b>`];
  if (v.over === 0 && v.perDay) lines.push(`That is about ${fmt(v.perDay)} a day for the ${v.daysLeft} days left${v.billsDue > 0 ? ", after the bills still due" : ""}.`);
  let top: { label: string; used: number } | null = null;
  for (const a of BUDGET_AREAS) { const lim = v.limits[a.key]; if (lim && lim > 0) { const used = (v.byArea[a.key] ?? 0) / lim; if (!top || used > top.used) top = { label: a.label, used }; } }
  if (top && top.used >= 0.5) lines.push(`${top.label} is closest to its limit, ${Math.round(top.used * 100)}% used.`);
  return { text: lines.join("\n"), buttons: [[open("Open budget", "/personal")]] };
}

// ---- bills ----
export async function billsReply(db: Db, uid: string, today: string): Promise<Reply> {
  const end = new Date(`${today}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 30);
  const until = end.toISOString().slice(0, 10);
  const [bills, subs] = await Promise.all([
    db.from("utility_bills").select("kind, provider, amount, currency, due_date").eq("user_id", uid).is("paid_on", null).not("due_date", "is", null).lte("due_date", until).order("due_date").limit(10),
    db.from("subscriptions").select("name, price, currency, next_payment, status").eq("user_id", uid).eq("status", "active").gte("next_payment", today).lte("next_payment", until).order("next_payment").limit(10),
  ]);
  type Row = { date: string; name: string; amount: number; currency: string };
  const rows: Row[] = [
    ...(bills.error ? [] : (bills.data ?? []) as unknown as { kind: string; provider: string | null; amount: number | string; currency: string; due_date: string }[]).map((b) => ({ date: b.due_date, name: b.provider || b.kind.charAt(0).toUpperCase() + b.kind.slice(1), amount: Number(b.amount), currency: b.currency })),
    ...(subs.error ? [] : (subs.data ?? []) as unknown as { name: string; price: number | string; currency: string; next_payment: string }[]).map((s) => ({ date: s.next_payment, name: s.name, amount: Number(s.price), currency: s.currency })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  if (!rows.length) return { text: "Nothing is due in the next 30 days." };
  return { text: ["<b>Coming up in the next 30 days</b>", ...rows.map((r) => `• ${e(r.name)}, ${short(r.date)}, ${formatCurrency(r.amount, r.currency)}`)].join("\n") };
}

// ---- the shopping list ----
type Hh = { id: string; active: boolean } | null;
/** Your household, if you are in one. It works while the owner's Pro is active. */
export async function householdOf(db: Db, uid: string): Promise<Hh> {
  const m = await db.from("household_members").select("household_id").eq("user_id", uid).maybeSingle();
  if (m.error || !m.data) return null;
  const id = (m.data as { household_id: string }).household_id;
  const h = await db.from("households").select("owner_id").eq("id", id).maybeSingle();
  if (h.error || !h.data) return null;
  return { id, active: !(await isLocked(db, (h.data as { owner_id: string }).owner_id, "household").catch(() => true)) };
}

export async function listReply(db: Db, uid: string): Promise<Reply> {
  const hh = await householdOf(db, uid);
  const r = await withColumnFallback(
    (cols) => { const q = db.from("shopping_list_items").select(cols); return (hh ? q.or(`user_id.eq.${uid},household_id.eq.${hh.id}`) : q.eq("user_id", uid)).order("created_at").limit(100); },
    "name, household_id, done", "name",
  );
  const rows = ((r.data ?? []) as unknown as { name: string; household_id?: string | null; done?: boolean }[]).filter((x) => !x.done);
  if (!rows.length) return { text: "Your list is empty. Add something with /add milk." };
  const shown = rows.slice(0, 25);
  return { text: [`<b>Your list (${rows.length})</b>`, ...shown.map((x) => `• ${e(x.name)}${x.household_id ? " (shared)" : ""}`), ...(rows.length > shown.length ? [`and ${rows.length - shown.length} more`] : [])].join("\n"), buttons: [[open("Open in app", hh ? "/personal/household" : "/personal/groceries/basket")]] };
}

/** Starts an add: in a household it asks Shared or Private; otherwise it adds to your own list straight away. */
export async function addReply(db: Db, uid: string, item: string): Promise<Reply> {
  const name = item.trim();
  if (!name) return { text: "What should I add? For example /add oat milk" };
  const hh = await householdOf(db, uid);
  // the item stays in the message text, so a long name is never cut: the buttons only say which list
  if (hh?.active) return { text: `${ADD_ASK[0]}${e(name)}${ADD_ASK[1]}`, buttons: [[{ text: "Shared", data: "ad:s" }, { text: "Private", data: "ad:p" }]] };
  return addToList(db, uid, name, false);
}

export async function addToList(db: Db, uid: string, name: string, shared: boolean): Promise<Reply> {
  const hh = shared ? await householdOf(db, uid) : null;
  const useShared = !!hh?.active;
  const base: Record<string, unknown> = { user_id: uid, product_key: keyOf(name), name: name.slice(0, 160), qty: 1 };
  const up = await db.from("shopping_list_items").upsert(base, { onConflict: "user_id,product_key" });
  if (up.error) return { text: missing(up.error.message) ? "The shopping list is not set up yet. Open the app once and try again." : "I could not add that. Try again in a moment." };
  // sets who sees it and brings back an item bought before (a database without the household columns just skips this)
  await db.from("shopping_list_items").update({ household_id: useShared ? hh!.id : null, done: false, done_by: null, done_at: null }).eq("user_id", uid).eq("product_key", base.product_key as string);
  if (useShared) await tellHousehold(db, uid, hh!.id);
  return { text: `Added ${e(name)} to ${useShared ? "the shared list" : "your list"}.`, buttons: [[open("Open in app", useShared ? "/personal/household" : "/personal/groceries/basket")]] };
}

/** The same message the app sends: who added, never what; one every 30 minutes at most. */
async function tellHousehold(db: Db, uid: string, hid: string) {
  try {
    const [others, prof] = await Promise.all([
      db.from("household_members").select("user_id").eq("household_id", hid).neq("user_id", uid),
      db.from("profiles").select("first_name, full_name, email").eq("id", uid).maybeSingle(),
    ]);
    const p = (prof.data ?? {}) as { first_name?: string | null; full_name?: string | null; email?: string | null };
    const name = (p.first_name || (p.full_name ?? "").split(" ")[0] || (p.email ?? "").split("@")[0] || "").trim();
    const slot = Math.floor(Date.now() / (30 * 60 * 1000));
    for (const o of (others.data ?? []) as { user_id: string }[]) if (await claimOnce(o.user_id, `household-list:${uid}:${slot}`)) await sendPush(o.user_id, "householdList", "householdList", { item: name });
  } catch { /* the message is optional */ }
}

/** Adds the product of a price answer ("Add to list" button). */
export async function addProductReply(db: Db, uid: string, prefix: string): Promise<Reply> {
  const p = findByPrefix(prefix, await loadProducts(db, uid));
  return p ? addReply(db, uid, fullName(p)) : { text: "I could not find that product any more." };
}
