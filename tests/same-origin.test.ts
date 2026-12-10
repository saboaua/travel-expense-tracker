import { sameOrigin } from "../src/lib/same-origin";

let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const req = (h: Record<string, string>) => new Request("https://app.example.com/api/admin/x", { method: "POST", headers: h });

eq("no Origin (not a browser page) passes", sameOrigin(req({})), true);
eq("same site passes", sameOrigin(req({ origin: "https://app.example.com", host: "app.example.com" })), true);
eq("another site is refused", sameOrigin(req({ origin: "https://evil.example", host: "app.example.com" })), false);
eq("forwarded host wins", sameOrigin(req({ origin: "https://app.example.com", host: "internal:3000", "x-forwarded-host": "app.example.com" })), true);
eq("a garbage Origin is refused", sameOrigin(req({ origin: "null", host: "app.example.com" })), false);
if (fail) process.exit(1);
console.log("same origin ok");
