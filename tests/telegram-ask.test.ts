import { askFromAi, cleanProduct, findByPrefix, parseAsk, parseProductCallback, pickProduct, productCallback, rankProducts } from "../src/lib/telegram-ask";

let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

// commands
eq("price command", parseAsk("/price corona extra"), { kind: "price", q: "corona extra" });
eq("price command with bot name", parseAsk("/price@LifolioBot Corona Extra?"), { kind: "price", q: "corona extra" });
eq("price without a product", parseAsk("/price"), { kind: "price", q: "" });
eq("budget", parseAsk("/budget"), { kind: "budget" });
eq("bills", parseAsk("/bills"), { kind: "bills" });
eq("list", parseAsk("/list"), { kind: "list" });
eq("add", parseAsk("/add oat milk"), { kind: "add", item: "oat milk" });
eq("idea keeps the text", parseAsk("/idea a dark mode for the receipts page"), { kind: "idea", text: "a dark mode for the receipts page" });
eq("idea is cut at 1000", (parseAsk(`/idea ${"x".repeat(1500)}`) as { text: string }).text.length, 1000);
eq("other commands are not questions", parseAsk("/summary"), null);

// sentences
eq("where cheapest", parseAsk("Where is Corona Extra cheapest?"), { kind: "price", q: "corona extra" });
eq("how much", parseAsk("how much is gouda 500g today?"), { kind: "price", q: "gouda 500g" });
eq("price of", parseAsk("what is the price of heineken"), { kind: "price", q: "heineken" });
eq("cheapest first", parseAsk("cheapest oat milk"), { kind: "price", q: "oat milk" });
eq("where can i buy", parseAsk("where can I buy rice 2kg cheapest"), { kind: "price", q: "rice 2kg" });
eq("budget sentence", parseAsk("how much is left in my budget?"), { kind: "budget" });
eq("bills sentence", parseAsk("what bills are due next?"), { kind: "bills" });
eq("what do i owe", parseAsk("what do I owe"), { kind: "bills" });
eq("list sentence", parseAsk("show me my shopping list"), { kind: "list" });
eq("add sentence", parseAsk("add bananas to my list"), { kind: "add", item: "bananas" });
eq("add plain", parseAsk("add oat milk"), { kind: "add", item: "oat milk" });
eq("add keeps the case", parseAsk("Add Coca Cola to the shopping list"), { kind: "add", item: "Coca Cola" });
eq("chat is not a question", parseAsk("hello there"), null);
eq("empty", parseAsk("   "), null);

// the AI can only pick a fixed question
eq("ai price", askFromAi({ intent: "price", query: "The Corona Extra?" }), { kind: "price", q: "corona extra" });
eq("ai budget", askFromAi({ intent: "budget" }), { kind: "budget" });
eq("ai idea is not allowed", askFromAi({ intent: "idea", query: "x" }), null);
eq("ai unknown", askFromAi({ intent: "delete everything" }), null);
eq("ai junk", askFromAi("nope"), null);
eq("ai price without a product", askFromAi({ intent: "price", query: "" }), null);

// matching
const items = [
  { key: "corona extra|355ml", text: "Corona Extra 355ml" },
  { key: "corona extra|6pk", text: "Corona Extra 6 pack" },
  { key: "heineken|330ml", text: "Heineken Bottle 330ml" },
  { key: "gouda|500g", text: "Gouda 500g" },
  { key: "gouda|young", text: "Gouda Young Slices" },
];
eq("all words must match", rankProducts("corona extra", items).map((c) => c.key), ["corona extra|355ml", "corona extra|6pk"]);
eq("start of a word", rankProducts("hein", items).map((c) => c.key), ["heineken|330ml"]);
eq("accents and case", rankProducts("HEINEKÉN", items).length, 1);
eq("no match", rankProducts("pizza", items), []);
eq("one clear match", pickProduct("heineken", items).kind, "one");
eq("two options are offered", pickProduct("corona", items).kind, "choose");
eq("exact wins", pickProduct("gouda 500g", items).kind, "one");
eq("none", pickProduct("pizza", items).kind, "none");
const many = Array.from({ length: 6 }, (_, i) => ({ key: `g${i}`, text: `Gouda variety ${i}` }));
eq("too many", pickProduct("gouda", many).kind, "many");
eq("up to four are offered", pickProduct("gouda", many.slice(0, 4)).kind, "choose");
eq("clean product", cleanProduct("The Corona Extra, please?"), "corona extra");

// buttons
const key = "x".repeat(200);
eq("callback fits Telegram", productCallback(key).length <= 64, true);
eq("callback round trip", parseProductCallback(productCallback("corona extra|355ml")), "corona extra|355ml");
eq("not ours", parseProductCallback("trip:1"), null);
eq("found by its start", findByPrefix(productCallback(key).slice(3), [{ key }])?.key, key);

if (fail) process.exit(1);
console.log("telegram ask: ok");
