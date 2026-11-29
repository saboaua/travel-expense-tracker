import { matchCommunity, lookupNames, productSig } from "../src/lib/personal/product-match";
import { productOffers, communityExternal } from "../src/lib/personal/best-prices";
import { buildProducts } from "../src/lib/personal/price-compare";
import { priceListLabel, productKey, type CommunityRow } from "../src/lib/personal/community";
import { checkShops, parsePrices, renameShops } from "../src/lib/personal/price-import";
import type { TrackerRow } from "../src/lib/personal/grocery";

let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const row = (name: string, price: number, store: string, date: string): TrackerRow => ({ name, normalized_name: name.toLowerCase(), category: "Snacks", unit_price: price, quantity: 1, unit: null, line_total: price, receipt: { store, purchase_date: date, currency: "AWG" } });
const cr = (name: string, size: string | null, store: string, price: number, extra: Partial<CommunityRow> = {}): CommunityRow => ({ product_key: productKey({ name, size, currency: "AWG", unit: null }), product_name: name, size_label: size, currency: "AWG", store_name: store, price, reporters: 1, last_month: "2026-11-01", ...extra });

const mine = buildProducts([row("Doritos Spicy Sweet Chili 262.2G", 11.25, "My Oreo Supermarket", "2026-11-27")]).products[0];
eq("filler words do not change the product", productSig("Doritos Sweet Chili Tortilla Chips"), productSig("Doritos Sweet Chili"));

const rows = [
  cr("Doritos Spicy Sweet Chili 262 g", "262 g", "Amazing Supermarket", 9.95),
  cr("Doritos Spicy Sweet Chili Tortilla Chips 262 g", "262 g", "Hua Run Supercenter", 10.45, { trusted: true, listed_on: "2026-11-29", reporters: 1, confirmed: true }),
  cr("Doritos Spicy Sweet Chili", null, "Ling & Sons Food Market", 11.95),
  cr("Doritos Spicy Sweet Chili 78 g", "78 g", "Small Bag Shop", 3.5),
  cr("Doritos Nacho Cheese 262 g", "262 g", "Other Shop", 8),
];
eq("any spelling of the same size, or no size, matches; another size or product does not", matchCommunity(mine, rows).map((r) => r.store_name), ["Amazing Supermarket", "Hua Run Supercenter", "Ling & Sons Food Market"]);

const offers = productOffers(mine, rows, [{ store: "superfood", storeName: "Super Food Plaza", itemId: "1", name: "Doritos Spicy Sweet Chili", size: "262 g", price: 10.95, url: null, fetchedAt: "2026-11-29", status: "same", confirmed: false, score: 1 }]);
eq("every source in one list, cheapest first", offers.map((o) => `${o.store}:${o.price}:${o.source}`), ["Amazing Supermarket:9.95:community", "Hua Run Supercenter:10.45:list", "Super Food Plaza:10.95:online", "My Oreo Supermarket:11.25:own", "Ling & Sons Food Market:11.95:community"]);
eq("the list price says when it was uploaded", offers.find((o) => o.source === "list")?.note, "Price list, Nov 29");
eq("only the cheapest is best", offers.map((o) => o.best), [true, false, false, false, false]);
eq("a price list label", [priceListLabel("2026-11-29"), priceListLabel(null, "2026-11-01"), priceListLabel(null)], ["Price list, Nov 29", "Price list, Nov 1", "Price list"]);

eq("the Smart cart and Best store get the prices under YOUR product key", communityExternal([mine], rows, "AWG").map((e) => `${e.store}:${e.key === mine.key}`), ["Amazing Supermarket:true", "Hua Run Supercenter:true", "Ling & Sons Food Market:true"]);
eq("names to ask the database for: all the words, filler left out", lookupNames([mine]), ["chili dorito spicy sweet"]);

// two shop sizes and a receipt with no size: never guessed
const noSize = buildProducts([row("Doritos Spicy Sweet Chili", 11.25, "My Oreo Supermarket", "2026-11-27")]).products[0];
eq("no size and two sizes listed: nothing guessed", matchCommunity(noSize, rows.slice(0, 1).concat(rows.slice(3, 4))).length, 0);
eq("no size and one size listed: matches", matchCommunity(noSize, rows.slice(0, 2)).length, 2);

// import: Country column and shop names
const p = parsePrices(["Store", "Product", "Price", "Currency", "Country"], [["Hua Run Supercenter", "Doritos 262 g", 10, "USD", "pa"], ["Ling & Sons", "Doritos 262 g", 9, "AWG", ""], ["Ling & Sons", "Milk", 3, "AWG", "xyz"]]);
if ("error" in p) throw new Error(p.error);
eq("a row's own country is read, an empty or invalid one is left for the page's", p.rows.map((r) => r.country ?? null), ["PA", null, null]);
const checks = checkShops(p.rows, ["Hong Kong Supercenter", "Ling & Sons Food Market"]);
eq("a spelling variant gets the known name; a shop nothing like it is new", checks.map((c) => `${c.name}:${c.status}:${c.suggestion}`), ["Ling & Sons:similar:Ling & Sons Food Market", "Hua Run Supercenter:new:null"]);
eq("a known shop is not listed", checkShops(p.rows, ["Hua Run Supercenter", "Ling & Sons"]).length, 0);
const renamed = renameShops(p.rows, { "Hua Run Supercenter": "Hong Kong Supercenter" });
eq("renamed rows move to the known shop", renamed.map((r) => `${r.store_name}|${r.store_key}`), ["Hong Kong Supercenter|hongkongsupercenter", "Ling & Sons|lingsons", "Ling & Sons|lingsons"]);

if (fail) process.exit(1);
console.log("ok product-match");
