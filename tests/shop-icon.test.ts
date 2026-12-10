import { shopIcon } from "../src/lib/personal/shop-icon";

let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

eq("amazon", shopIcon("Amazon order"), "package");
eq("aliexpress", shopIcon("AliExpress order"), "truck");
eq("anthropic", shopIcon("Anthropic, PBC"), "bot");
eq("kooyman", shopIcon("Kooyman Megastore Aruba"), "hammer");
eq("villa", shopIcon("Villa Exclusivo Aruba"), "sofa");
eq("do it center is a plain shop", shopIcon("Do it Center"), "store");
eq("supermarket", shopIcon("Super Food Plaza"), "basket");
eq("pharmacy", shopIcon("Farmacia Botica"), "pill");
eq("nothing known", shopIcon("Zzz"), "store");
if (fail) process.exit(1);
console.log("shop icon ok");
