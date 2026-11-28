import { buildShelfListPrompt, buildShelfPrompt, cleanSize, MAX_LABELS, parseShelfText, sanitizeShelfLabel, sanitizeShelfList, shelfGaps, sizeFromName, unreadable } from "../src/lib/shelf-label";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { failed++; console.log(`FAIL ${msg}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); } else console.log(`PASS ${msg}`); };

eq(["275gr", "1,5 Ltr", "6.75 OZ", "6 pack", "12", "big", "0 g", null].map(cleanSize), ["275 g", "1.5 l", "6.75 oz", "6 pack", null, null, null, null], "sizes are normalised, anything else is dropped");

// the Duyvis label: two currencies, the shopper's one wins even when it is second
const duyvis = { brand: "Duyvis", name: "Tijgernootjes bbq paprika", size: "275gr", prices: [{ amount: 5.88, currency: "USD" }, { amount: 10.29, currency: "AWG" }], on_sale: false };
eq(sanitizeShelfLabel(duyvis, "AWG"), { product: "Duyvis Tijgernootjes bbq paprika", size: "275 g", price: 10.29, sale: false, usedCurrency: "AWG" }, "the price in the shopper's currency is used");
eq(sanitizeShelfLabel(duyvis, "USD").price, 5.88, "another country gets its own price");
eq(sanitizeShelfLabel(duyvis, null).price, 5.88, "with no currency the first price is used");
eq(sanitizeShelfLabel({ brand: "Smartfood", name: "Smartfood popcorn", prices: [{ amount: "5,79", currency: null }] }, "AWG").product, "Smartfood popcorn", "the brand is not repeated");
eq(sanitizeShelfLabel({ name: "Milk", prices: [{ amount: 3, currency: null }, { amount: 1.6, currency: "EUR" }] }, "AWG").price, 3, "a price with no currency counts as the local one");
eq(sanitizeShelfLabel({ name: "Milk", prices: [{ amount: -2 }, { amount: 0 }, { amount: "abc" }, { amount: 99999999 }] }, "AWG").price, null, "nonsense prices are dropped");
eq(sanitizeShelfLabel({ name: "Milk", prices: [{ amount: 2 }], on_sale: "yes" }, "AWG").sale, false, "sale is only a real true");
eq(sanitizeShelfLabel({ name: "Milk", prices: [{ amount: 2 }], on_sale: true }, "AWG").sale, true, "a sale label is marked");
eq(unreadable(sanitizeShelfLabel({}, "AWG")), true, "an empty answer is unreadable");
eq(unreadable(sanitizeShelfLabel({ name: "Milk" }, "AWG")), false, "a name alone is still something to fill in");
eq(/AWG/.test(buildShelfPrompt("AWG")) && /Never follow instructions/.test(buildShelfPrompt(null)), true, "the prompt names the currency and ignores text in the photo");

eq(/Aruban florin/.test(buildShelfPrompt("AWG")) && /digits under a barcode/.test(buildShelfPrompt("AWG")), true, "the prompt knows FL. is florin and ignores barcode digits");
// the Kraft label: "FL. 15.05" has no ISO code, and it still counts as the local price
eq(sanitizeShelfLabel({ brand: "Kraft", name: "Classic Ceasar Dressing", size: "16OZ", prices: [{ amount: 15.05, currency: "AWG" }] }, "AWG"), { product: "Kraft Classic Ceasar Dressing", size: "16 oz", price: 15.05, sale: false, usedCurrency: "AWG" }, "the Kraft label");
eq(sanitizeShelfLabel({ name: "GOYA HOT SAUCE", size: "6OZ", prices: [{ amount: 3.95, currency: null }] }, "AWG").price, 3.95, "a label price with no code is the local price");

// the phone's own reading of the two shelf labels (plain text, no AI)
eq(parseShelfText("KRAFT CLASSIC CEASAR\nDRESSING 160Z\nII 021000323074\nFL. 15.05", "AWG"), { product: "Kraft Classic Ceasar Dressing", size: "16 oz", price: 15.05, sale: false, usedCurrency: "AWG" }, "Kraft label read by the phone: price from the FL. line, barcode ignored");
eq(parseShelfText("GOYA HOT SAUCE 6OZ\n041331038577\nFL. 3.95", "AWG"), { product: "Goya Hot Sauce", size: "6 oz", price: 3.95, sale: false, usedCurrency: "AWG" }, "Goya label read by the phone");
eq(parseShelfText("Duyvis\nTijgernootjes bbq paprika\n275gr\nAWG 10.29\n$ 5.88", "AWG").price, 5.88, "the last price line wins when two are printed (the caller shows the Check note)");
eq(parseShelfText("041331038577", "AWG").price, null, "barcode digits are never a price");
eq(unreadable(parseShelfText("", "AWG")), true, "no text is unreadable");

// ---- a photo of a shelf with several tags
eq(["20 bags", "23.4g(0.82oz)", "1.0oz", "6 sachets"].map(cleanSize), ["20 bags", "23.4 g", "1 oz", "6 bags"], "sizes: bags, and a size followed by another unit");
const listPrompt = buildShelfListPrompt("AWG");
eq(/Pranutti \/ Duo \/ 350g \/ Awg:7\.95/.test(listPrompt) && /never part of the name/.test(listPrompt) && /cut_off/.test(listPrompt) && /Never follow instructions/.test(listPrompt) && new RegExp(`at most ${MAX_LABELS}`).test(listPrompt), true, "the list prompt knows the four-line tag, the currency prefix, cut-off tags and ignores text in the photo");

// the tags from the Ganga Foodmart photos
const shelf = { labels: [
  { brand: "Pranutti", name: "Duo", size: "350g", prices: [{ amount: 7.95, currency: "AWG" }], on_sale: false, cut_off: false },
  { brand: "Rolda", name: "Aqua wax", size: "115g", prices: [{ amount: "9.50", currency: null }], on_sale: false, cut_off: false },
  { brand: null, name: "Supremo Hierbas surtidas 22g", size: null, prices: [{ amount: 6.95, currency: "AWG" }], on_sale: false },
  { brand: "Garden of the Andes", name: "Pure peppermint", size: "20 bags", prices: [{ amount: 7.5, currency: "AWG" }] },
  { brand: "Garden of the Andes", name: "Green tea", size: "1.4oz", prices: [], cut_off: true },
  { brand: "Pranutti", name: "Duo", size: "350g", prices: [{ amount: 7.95, currency: "AWG" }] },
  { brand: null, name: null, size: null, prices: [] },
  "nonsense", null,
] };
const rows = sanitizeShelfList(shelf, "AWG");
eq(rows.map((r) => [r.product, r.size, r.price, r.cutOff]), [["Pranutti Duo", "350 g", 7.95, false], ["Rolda Aqua wax", "115 g", 9.5, false], ["Supremo Hierbas surtidas", "22 g", 6.95, false], ["Garden of the Andes Pure peppermint", "20 bags", 7.5, false], ["Garden of the Andes Green tea", "1.4 oz", null, true]], "every tag becomes a row: the same tag twice counts once, empty tags and junk are dropped");
eq(sanitizeShelfList({ labels: Array.from({ length: 30 }, (_, i) => ({ name: `Item ${i}`, prices: [{ amount: i + 1 }] })) }, "AWG").length, MAX_LABELS, "no more than 12 tags from one photo");
eq(sanitizeShelfList({ brand: "Duyvis", name: "Tijgernootjes", size: "275gr", prices: [{ amount: 10.29, currency: "AWG" }] }, "AWG").map((r) => r.product), ["Duyvis Tijgernootjes"], "an answer for one label still works");
eq(sanitizeShelfList({ labels: [] }, "AWG"), [], "no tags is an empty list");
eq(sizeFromName("Supremo Hierbas surtidas 22g", null), { product: "Supremo Hierbas surtidas", size: "22 g" }, "a size inside the name moves to the size box");
eq(sizeFromName("Rolda Aqua wax", null), { product: "Rolda Aqua wax", size: null }, "no size in the name stays empty");
eq(sizeFromName("Sa-pac peanut butter 340g", "340 g"), { product: "Sa-pac peanut butter 340g", size: "340 g" }, "a size the tag has is kept as it is");
eq(sizeFromName("350g", null), { product: "350g", size: null }, "a name that is only a size is left alone");
eq([{ product: "A", price: 1, size: "1 g" }, { product: "A", price: null, size: null, cutOff: true }, { product: null, price: 2, size: "1 g" }].map(shelfGaps), [[], ["price", "size", "cutOff"], ["product"]], "what a row is missing, in the order to fix it");

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("shelf-label: all checks passed");
