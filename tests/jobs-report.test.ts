import { reportEmail, reportMessage, reportPhotoPaths, reportRows, reportUrl, telegramShareLink, whatsappShare, type PublicReport, type ReportAnswer } from "../src/lib/jobs/report";
let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const ok = (m: string, c: unknown) => { if (!c) { fail++; console.error(`FAIL ${m}`); } };
const answers: ReportAnswer[] = [
  { l: "Free chlorine (ppm)", t: "number", v: 2.5 }, { l: "Filter cleaned", t: "yesno", v: true }, { l: "Leak found", t: "yesno", v: false },
  { l: "Water clarity", t: "choice", v: "Clear" }, { l: "Empty", t: "text", v: "  " }, { l: "Photos", t: "photo", v: ["o/j/a.jpg", "o/j/b.jpg"] },
];
eq("rows skip photos and empty answers, read yes and no as words", reportRows(answers), [{ label: "Free chlorine (ppm)", text: "2.5" }, { label: "Filter cleaned", text: "Yes" }, { label: "Leak found", text: "No" }, { label: "Water clarity", text: "Clear" }]);
eq("photo paths in order", reportPhotoPaths(answers), ["o/j/a.jpg", "o/j/b.jpg"]);
eq("odd input does not break it", reportRows([null as unknown as ReportAnswer, { l: 5 as unknown as string, t: "text", v: "x" }]), []);
eq("the address", reportUrl("https://app.example", "abc"), "https://app.example/report/abc");
const msg = reportMessage({ client: "Ana Maria Lopez", business: "Blue Water Pools", kind: "service", trade: "pool", date: "2026-12-15", url: "https://x/report/t" });
ok("the message names the client, the work, the day, the link and the business", msg.startsWith("Hi Ana,") && msg.includes("pool service") && msg.includes("December 15") && msg.includes("https://x/report/t") && msg.endsWith("Blue Water Pools"));
eq("whatsapp goes to the client's number", whatsappShare("+297 555-1234", "hi").startsWith("https://wa.me/2975551234?text="), true);
eq("no number: pick a contact", whatsappShare(null, "hi"), "https://wa.me/?text=hi");
ok("telegram share link carries both", telegramShareLink("https://x/r", "a b").includes("url=https%3A%2F%2Fx%2Fr") && telegramShareLink("https://x/r", "a b").includes("text=a%20b"));
const rep: PublicReport = { business: { name: "Blue <Water> Pools", phone: "297 555 1234", email: "hi@bw.example", address: "Palm Beach 12", trade: "pool", note: "Thank you!", has_logo: true }, client: "Ana", kind: "service", job_date: "2026-12-15", started_at: null, done_at: null, who: "Maria", asset: "Main pool", notes: "All good <b>", answers };
const mail = reportEmail(rep, "https://x/report/t", "https://x/api/report/t/logo");
ok("subject names the business and the work", mail.subject === "Blue <Water> Pools: your pool service is done");
ok("the email shows readings, the button, the contact and the logo", mail.html.includes("Free chlorine") && mail.html.includes("See photos and details") && mail.html.includes("297 555 1234") && mail.html.includes('src="https://x/api/report/t/logo"') && mail.text.includes("Filter cleaned: Yes"));
ok("nothing from the business is put into the page as markup", !mail.html.includes("<Water>") && !mail.html.includes("<b>") && mail.html.includes("Blue &lt;Water&gt; Pools"));
ok("no logo, no picture", !reportEmail(rep, "u", null).html.includes("<img"));
if (fail) process.exit(1);
console.log("jobs report ok");
