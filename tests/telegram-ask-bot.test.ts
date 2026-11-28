// Run with: npx tsx tests/telegram-ask-bot.test.ts
// Drives the real bot against the in-memory fake Supabase, with Telegram and Gemini stubbed: asking prices, budget, bills, the list, ideas, the Pro gate and the daily limit.
import { createClient } from "@supabase/supabase-js";
import { createFakeSupabase, SERVICE_KEY } from "./e2e/fake-supabase.mjs";
import { addDaysISO, todayISO } from "../src/lib/utils";

let failed = 0;
const eq = (a: unknown, b: unknown, m: string) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log(ok ? "PASS" : "FAIL", m, ok ? "" : `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); if (!ok) failed++; };
const yes = (c: unknown, m: string) => eq(!!c, true, m);

process.env.TELEGRAM_BOT_TOKEN = "123:TEST";
process.env.GEMINI_API_KEY = "test-key";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const sent: { method: string; body: Record<string, unknown> }[] = [];
const realFetch = globalThis.fetch;
let aiAnswer: Record<string, unknown> = { intent: "none", query: "" };
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.includes("api.telegram.org/")) {
    sent.push({ method: url.split("/").pop() as string, body: init?.body ? JSON.parse(String(init.body)) : {} });
    return Response.json({ ok: true, result: {} });
  }
  if (url.includes("generativelanguage.googleapis.com")) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(aiAnswer) }] } }] });
  return realFetch(input, init);
}) as typeof fetch;

async function main() {
const { handleCallback, handleMessage } = await import("../src/lib/telegram-bot");
const fake = createFakeSupabase();
const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const today = todayISO();
for (const t of ["profiles", "grocery_receipts", "grocery_items", "grocery_price_matches", "personal_budgets", "personal_spends", "utility_bills", "subscriptions", "shopping_list_items", "support_requests", "user_plans", "pro_limits", "store_catalog", "telegram_notify_prefs", "personal_projects", "personal_expenses", "fixed_costs", "fixed_entries", "savings_plans", "savings_events", "fuel_fillups", "grocery_online_matches", "grocery_online_prefs", "grocery_item_rules", "push_subscriptions", "household_members", "households"]) fake.table(t);
fake.table("profiles").push({ id: USER, role: "user", email: "pat@example.com", full_name: "Pat Tester", telegram_id: 777, telegram_default_trip_id: null }, { id: ADMIN, role: "admin", email: "admin@example.com", full_name: "Ada", telegram_id: 999, telegram_default_trip_id: null });
const used = new Map<string, number>();
let splitAdjust: { currency: string; amount: number }[] = [];
fake.setRpcHook(async (name: string, body: Record<string, unknown>) => {
  if (name === "claim_telegram_question") {
    const k = `${body.p_user}|${body.p_day}`; const n = used.get(k) ?? 0;
    if (n >= Number(body.p_limit)) return { status: 200, body: false };
    used.set(k, n + 1); return { status: 200, body: true };
  }
  if (name === "community_search") return { status: 200, body: [{ product_key: (body.keys as string[])[0], product_name: "Gouda Slices", size_label: null, currency: "AWG", store_name: "Budget Mart", price: 4, reporters: 3, last_month: "2026-11-01", confirmed: true }] };
  if (name === "household_split_adjust_for") return { status: 200, body: splitAdjust };
  return null;
});
await fake.listen(3196);
const db = createClient("http://127.0.0.1:3196", SERVICE_KEY, { auth: { persistSession: false } });

const msg = (text: string, from = 777, type = "private") => ({ chat: { id: 5, type }, from: { id: from }, text });
const texts = () => sent.filter((s) => s.method === "sendMessage");
const lastText = () => String(texts().at(-1)?.body.text ?? "");
const lastButtons = () => ((texts().at(-1)?.body.reply_markup as { inline_keyboard: { text: string; callback_data?: string; url?: string }[][] } | undefined)?.inline_keyboard ?? []).flat();
const press = (data: string, from = 777) => handleCallback(db, { id: "cb", data, from: { id: from }, message: { chat: { id: 5, type: "private" } } });

// prices: Corona Extra at two stores, Heineken in two sizes
const rc = (id: string, store: string, days: number) => ({ id: `7a000000-0000-4000-8000-00000000${id}`, user_id: USER, store, purchase_date: addDaysISO(today, days), total: 10, currency: "AWG", prices_only: false, created_at: new Date().toISOString() });
const it = (n: string, rid: string, name: string, price: number) => ({ id: `7b000000-0000-4000-8000-00000000${n}`, receipt_id: `7a000000-0000-4000-8000-00000000${rid}`, user_id: USER, name, normalized_name: name.toLowerCase(), category: "Drinks", quantity: 1, unit_price: price, line_total: price, unit: null, created_at: new Date().toISOString() });
fake.table("grocery_receipts").push(rc("a001", "Ling and Sons", -3), rc("a002", "Super Food Plaza", -10), rc("a003", "Ling and Sons", -2));
fake.table("grocery_items").push(it("b001", "a001", "Corona Extra", 2.45), it("b002", "a002", "Corona Extra", 2.1), it("b003", "a003", "Heineken Bottle 330ml", 2.2), it("b004", "a003", "Heineken 6 pack", 12.5));

// 1. Free: asking is a Pro feature, and nothing is saved
await handleMessage(db, msg("/price corona extra"));
yes(/Pro/.test(lastText()), "a Free person is told it is a Pro feature");
yes(!/Super Food/.test(lastText()), "...and gets no answer");

// 2. Pro: the best price and where
fake.table("user_plans").push({ user_id: USER, plan: "pro", period: "monthly", ends_on: null });
await handleMessage(db, msg("/price corona extra"));
yes(/Corona Extra/.test(lastText()) && /Super Food Plaza/.test(lastText()) && /2\.10/.test(lastText()), "the cheapest store and price: " + lastText());
yes(/last paid/.test(lastText()) && /Ling and Sons/.test(lastText()), "what you last paid: " + lastText());
eq(lastButtons().map((b) => b.text), ["Open in app", "Add to list", "Watch this price"], "the three buttons");

// 3. A sentence, read by the rules
await handleMessage(db, msg("Where is Corona Extra cheapest?"));
yes(/Super Food Plaza/.test(lastText()), "a sentence works the same");

// 4. An unclear product asks which
await handleMessage(db, msg("price of heineken"));
eq(lastText(), "Which one?", "two sizes: it asks which");
const choose = lastButtons();
eq(choose.length, 2, "one button for each");
await press(String(choose[0].callback_data));
yes(/Heineken/.test(lastText()) && /Ling and Sons/.test(lastText()), "the chosen one is answered: " + lastText());

// 5. No match
await handleMessage(db, msg("/price pizza"));
yes(/no price for/.test(lastText()), "nothing known says so");

// 6. Budget
fake.table("personal_budgets").push({ id: "7c000000-0000-4000-8000-00000000c001", user_id: USER, month: null, amount: 1000, currency: "AWG", limits: {}, alert_at_80: false });
await handleMessage(db, msg("how much is left in my budget?"));
yes(/left of/.test(lastText()) && /1,000/.test(lastText()), "the budget answer: " + lastText());

// 7. Bills
fake.table("utility_bills").push({ id: "7d000000-0000-4000-8000-00000000d001", user_id: USER, kind: "water", provider: "WEB Aruba", bill_month: today.slice(0, 8) + "01", amount: 85, currency: "AWG", exchange_rate: 1, amount_usd: 47.5, paid_on: null, due_date: addDaysISO(today, 5) });
fake.table("utility_bills").push({ id: "7d000000-0000-4000-8000-00000000d002", user_id: ADMIN, kind: "water", provider: "Someone else", bill_month: today.slice(0, 8) + "01", amount: 1, currency: "AWG", exchange_rate: 1, amount_usd: 1, paid_on: null, due_date: addDaysISO(today, 5) });
await handleMessage(db, msg("/bills"));
yes(/WEB Aruba/.test(lastText()) && !/Someone else/.test(lastText()), "your bills only: " + lastText());

// 8. The list: add, then show
await handleMessage(db, msg("/add oat milk"));
yes(/Added/.test(lastText()), "an item is added: " + lastText());
eq(fake.table("shopping_list_items").filter((r: { user_id: string }) => r.user_id === USER).length, 1, "it is on your list");
await handleMessage(db, msg("show me my shopping list"));
yes(/oat milk/.test(lastText()), "the list shows it: " + lastText());
await press(String(`al:${"corona extra"}`));
yes(/could not find|Added/.test(lastText()), "the add button answers");

// 8b. Community prices: shown only for a person who shares their own, and only ones several people reported
fake.table("grocery_receipts").push(rc("a004", "Ling and Sons", -1));
fake.table("grocery_items").push(it("b005", "a004", "Gouda Slices", 5));
await handleMessage(db, msg("/price gouda slices"));
yes(/Ling and Sons/.test(lastText()) && !/Budget Mart/.test(lastText()), "without sharing, no community price: " + lastText());
fake.table("profiles").find((r: { id: string }) => r.id === USER).share_prices = true;
await handleMessage(db, msg("/price gouda slices"));
yes(/Budget Mart/.test(lastText()) && /4\.00/.test(lastText()) && /other shoppers/.test(lastText()), "with sharing, the cheaper community price is named: " + lastText());

// 8c. The cost split changes the budget answer: your share instead of what you paid
await handleMessage(db, msg("/budget"));
const plain = lastText();
splitAdjust = [{ currency: "AWG", amount: 100 }];
await handleMessage(db, msg("/budget"));
yes(plain !== lastText() && /left of/.test(lastText()), "the split changes what is left: " + plain + " -> " + lastText());
splitAdjust = [];

// 8d. A long item name is never cut when the household is asked Shared or Private
const HID = "a1000000-0000-4000-8000-000000000001";
fake.table("households").push({ id: HID, owner_id: USER, currency: "AWG", split_on: false, split_from: null });
fake.table("household_members").push({ household_id: HID, user_id: USER, role: "owner" });
const longName = "Organic whole grain oat milk with calcium, 1 litre carton, the big family pack";
await handleMessage(db, msg(`/add ${longName}`));
yes(/to which list\?/.test(lastText()) && lastButtons().map((b) => b.text).join() === "Shared,Private", "a household is asked which list: " + lastText());
const askText = lastText();
await handleCallback(db, { id: "cb", data: "ad:s", from: { id: 777 }, message: { chat: { id: 5, type: "private" }, text: askText } });
const longRow = fake.table("shopping_list_items").find((r: { name: string }) => r.name === longName);
yes(longRow && longRow.household_id === HID, "the whole name is saved on the shared list");
fake.table("households").length = 0; fake.table("household_members").length = 0;

// 9. The daily limit: 30 by default, set to 3 by the admin here (3 questions were asked since the plan began)
const before = used.get(`${USER}|${today}`) ?? 0;
fake.table("pro_limits").push({ id: 1, starts_telegram_ask: "2026-01-01", pro_telegram_questions: before + 1 });
await handleMessage(db, msg("/budget"));
yes(/left of/.test(lastText()), "the last allowed question is answered");
await handleMessage(db, msg("/budget"));
yes(/used your \d+ questions for today/.test(lastText()), "then it says the limit is reached: " + lastText());
fake.table("pro_limits").length = 0;

// 10. Private: groups are ignored, and nothing asked is stored anywhere
await handleMessage(db, msg("/price corona extra", 777, "group"));
yes(/private chat/.test(lastText()), "a group is told to use a private chat");
await handleMessage(db, msg("/price zzsecretzz"));
const stored = JSON.stringify(["support_requests", "shopping_list_items", "telegram_notify_prefs", "profiles", "user_plans", "pro_limits"].map((t) => fake.table(t)));
yes(!/zzsecretzz/.test(stored), "what was asked is not stored");
eq(fake.table("support_requests").length, 0, "no request was created by asking");

// 11. A sentence the rules cannot read goes to the AI, which can only pick a fixed question
aiAnswer = { intent: "budget", query: "" };
await handleMessage(db, msg("cuanto me queda este mes"));
yes(/left of/.test(lastText()), "the AI reads a Spanish sentence as a budget question");
aiAnswer = { intent: "drop table", query: "" };
const beforeAi = used.get(`${USER}|${today}`) ?? 0;
await handleMessage(db, msg("do something strange"));
yes(/did not get that/.test(lastText()), "an unknown intent is not followed");
eq(used.get(`${USER}|${today}`) ?? 0, beforeAi, "a sentence nobody could read does not use up a question");

// 12. Ideas: free for everyone, saved for the admins, limited to 5 a day
fake.table("user_plans").length = 0;
await handleMessage(db, msg("/idea"));
yes(/Write your idea/.test(lastText()), "an empty idea asks for the text");
await handleMessage(db, msg("/idea a dark mode for the receipts page"));
yes(/Saved, thanks/.test(lastText()) && /Only this text is shared/.test(lastText()), "the idea is saved and says what is shared: " + lastText());
const idea = fake.table("support_requests")[0];
eq([idea?.subject, idea?.message, idea?.email], ["Idea (Telegram)", "a dark mode for the receipts page", "pat@example.com"], "the idea reaches the admins' requests");
for (let i = 0; i < 5; i++) await handleMessage(db, msg(`/idea number ${i}`));
yes(/5 ideas today/.test(lastText()), "the sixth idea in a day is held back");
await handleMessage(db, msg("/price corona extra"));
yes(/Pro/.test(lastText()), "without Pro asking is held back again");

await fake.close();
globalThis.fetch = realFetch;
}
main().then(() => { if (failed) process.exitCode = 1; }, (e) => { console.error(e); process.exitCode = 1; });
