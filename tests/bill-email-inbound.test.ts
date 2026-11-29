import { billRow, handleInbound, normAccount, gmailAuthPasses, senderVerified, verifyMode } from "../src/lib/bill-email-inbound";
import { parseBillEmail, type ParsedBill } from "../src/lib/personal/bill-email";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};

// a tiny in-memory stand-in for the database client
type Row = Record<string, unknown>;
function makeDb(seed: Record<string, Row[]>) {
  const t: Record<string, Row[]> = { bill_email_addresses: [], bill_email_senders: [], bill_email_log: [], utility_bills: [], grocery_receipts: [], grocery_items: [], ...seed };
  const uploads: { path: string }[] = [];
  let n = 0;
  const from = (name: string) => {
    const tbl = (t[name] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" | "delete" = "select"; let patch: Row = {}; let head = false; let slice: [number, number] | null = null; let single = false;
    const q: Record<string, unknown> = {
      select: (_c?: string, o?: { head?: boolean }) => { head = !!o?.head; return q; },
      insert: (r: Row | Row[]) => { op = "insert"; if (Array.isArray(r)) { r.forEach((x) => tbl.push({ id: `id${++n}`, ...x })); op = "select"; filters.push(() => false); return q; } patch = { id: `id${++n}`, created_at: new Date().toISOString(), ...r }; return q; },
      update: (r: Row) => { op = "update"; patch = r; return q; },
      delete: () => { op = "delete"; return q; },
      eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q; },
      in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return q; },
      gte: (c: string, v: string) => { filters.push((r) => String(r[c]) >= v); return q; },
      ilike: (c: string, v: string) => { filters.push((r) => String(r[c]).toLowerCase() === v.toLowerCase()); return q; },
      order: () => q, range: (a: number, b: number) => { slice = [a, b + 1]; return q; }, limit: () => q,
      maybeSingle: () => { single = true; return q; },
      single: () => { single = true; return q; },
      then: (res: (v: unknown) => void) => {
        let hit = tbl.filter((r) => filters.every((f) => f(r)));
        if (slice) hit = hit.slice(...slice);
        if (op === "insert") { tbl.push(patch); res({ data: single ? { id: patch.id } : null, error: null }); return; }
        if (op === "update") { hit.forEach((r) => Object.assign(r, patch)); res({ data: null, error: null }); return; }
        if (op === "delete") { t[name] = tbl.filter((r) => !hit.includes(r)); res({ data: null, error: null }); return; }
        res({ data: single ? hit[0] ?? null : hit, count: hit.length, error: head ? null : null });
      },
    };
    return q;
  };
  const storage = { from: () => ({ upload: async (path: string) => { uploads.push({ path }); return { error: null }; } }) };
  return { db: { from, storage } as never, t, uploads };
}

const TOKEN = "tok123456789012345";
const seed = () => ({
  bill_email_addresses: [{ user_id: "u1", token: TOKEN }],
  bill_email_senders: [{ user_id: "u1", email: "bocuenta@oci.webaruba.com" }, { user_id: "u1", email: "noreply@elmar.aw" }],
});
const webMail = (extra: Record<string, unknown> = {}) => ({
  From: "OIC Mail Service <bocuenta@oci.webaruba.com>", To: `bills-${TOKEN}@in.example.com`, Subject: "Your WEB Aruba Nov 2026 Bill - Account 1881500000", Date: "2026-11-11T22:07:00Z", MessageID: "m1",
  TextBody: "Billing Period:08-10-2026 - 07-11-2026\nDue Date:09-12-2026\nCurrent Charges:67.1", ...extra,
});

(async () => {
  const notes: unknown[] = [];
  const notify = async (u: string, b: unknown) => { notes.push([u, b]); };

  let m = makeDb(seed());
  let r = await handleInbound(m.db, webMail(), notify);
  eq(r.ok && r.status, "added", "an allowed sender's bill is added");
  const bill = m.t.utility_bills[0];
  eq([bill.user_id, bill.kind, bill.provider, bill.bill_month, bill.amount, bill.due_date, bill.paid_on, bill.source, bill.needs_check], ["u1", "water", "WEB Aruba", "2026-11-01", 67.1, "2026-12-09", null, "email", false], "the bill is unpaid, for the month its period ends in");
  eq(notes, [["u1", { company: "WEB Aruba", month: "November", due: "2026-12-09" }]], "one alert, with no amount");
  eq(m.t.bill_email_log.map((l) => l.status), ["added"], "the log says added");

  r = await handleInbound(m.db, webMail({ MessageID: "m2" }), notify);
  eq([r.ok && r.status, m.t.utility_bills.length, notes.length], ["skipped_duplicate", 1, 1], "the same bill twice is added once, with no second alert");

  m = makeDb(seed());
  r = await handleInbound(m.db, webMail({ From: "Spam <promo@shop.com>" }), notify);
  eq([r.ok && r.status, m.t.utility_bills.length], ["ignored_sender", 0], "a sender not on the list is ignored but logged");

  m = makeDb({ ...seed(), bill_email_senders: [...seed().bill_email_senders, { user_id: "u1", email: "billing@unknown.com" }] });
  r = await handleInbound(m.db, webMail({ From: "billing@unknown.com", Subject: "Hello", TextBody: "Hello, nothing useful here" }), notify);
  eq([r.ok && r.status, m.t.utility_bills.length], ["unreadable", 0], "an allowed sender with an unreadable layout is logged, not guessed");

  m = makeDb(seed());
  r = await handleInbound(m.db, { From: "Gmail Team <forwarding-noreply@google.com>", To: `bills-${TOKEN}@in.example.com`, Subject: "Gmail Forwarding Confirmation", TextBody: "Confirmation code: 482913321", Date: "2026-11-01" }, notify);
  eq([r.ok && r.status, m.t.bill_email_log[0].code], ["confirmation", "482913321"], "Gmail's code is saved in the log even though Google is not on the list");

  m = makeDb(seed());
  r = await handleInbound(m.db, webMail({ To: "bills-unknowntoken0000@in.example.com" }), notify);
  eq([r.ok && r.status, m.t.utility_bills.length, m.t.bill_email_log.length], ["no_address", 0, 0], "an unknown address stores nothing");

  m = makeDb({ ...seed(), utility_bills: [{ user_id: "u1", kind: "phone", provider: "web aruba", bill_month: "2026-10-01" }] });
  await handleInbound(m.db, webMail(), notify);
  eq([m.t.utility_bills[1]?.kind, m.t.utility_bills[1]?.provider], ["phone", "web aruba"], "the type and wording you already use for a company are kept");

  m = makeDb(seed());
  await handleInbound(m.db, webMail({ Attachments: [{ Name: "bill.pdf", ContentType: "application/pdf", Content: Buffer.from("%PDF-1").toString("base64"), ContentLength: 6 }] }), notify);
  eq([m.uploads.length, m.uploads[0]?.path.startsWith("u1/personal/utilities/"), String(m.t.utility_bills[0].receipt_path).endsWith(".pdf")], [1, true, true], "the PDF is stored with the bill");

  // your own account numbers: the same company also bills a parent
  const accts = (accounts: string[]) => ({ ...seed(), bill_email_senders: [{ user_id: "u1", email: "bocuenta@oci.webaruba.com", accounts }, { user_id: "u1", email: "noreply@elmar.aw", accounts: ["541324-1019191"] }] });
  const forMom = webMail({ Subject: "Your WEB Aruba Nov 2026 Bill - Account 1770442100", MessageID: "m9" });
  m = makeDb(accts(["1881500000"]));
  r = await handleInbound(m.db, forMom, notify);
  eq([r.ok && r.status, m.t.utility_bills.length, m.t.bill_email_log[0]?.status, m.t.bill_email_log[0]?.account], ["wrong_account", 0, "wrong_account", "1770442100"], "a bill for another account is skipped, with its account shown in the log");
  m = makeDb(accts(["1881500000"]));
  r = await handleInbound(m.db, webMail(), notify);
  eq([r.ok && r.status, m.t.utility_bills.length, m.t.bill_email_log[0]?.account], ["added", 1, "1881500000"], "a bill for your account is added and the log keeps its account");
  m = makeDb(accts([]));
  r = await handleInbound(m.db, forMom, notify);
  eq([r.ok && r.status, m.t.utility_bills.length], ["added", 1], "with no accounts listed every account from the sender is added");
  m = makeDb(accts(["1881 500 000"]));
  r = await handleInbound(m.db, webMail(), notify);
  eq(r.ok && r.status, "added", "spaces and dashes in the listed number do not matter");
  m = makeDb(accts(["541324-1019191"]));
  r = await handleInbound(m.db, { From: "noreply@elmar.aw", To: `bills-${TOKEN}@in.example.com`, Subject: "Your new ELMAR bill is ready", Date: "2026-10-21", MessageID: "e1", TextBody: "Account Number: 5413241019191\n- New Bill Amount: AWG 116.17\n- Bill Due Date: Dec 14, 2026" }, notify);
  eq([r.ok && r.status, m.t.utility_bills[0]?.amount], ["added", 116.17], "Elmar's account matches with or without the dash");
  m = makeDb(accts(["541324-1019191"]));
  r = await handleInbound(m.db, { From: "noreply@elmar.aw", To: `bills-${TOKEN}@in.example.com`, Subject: "Your new ELMAR bill is ready", Date: "2026-10-21", MessageID: "e2", TextBody: "Account Number: 600118-2204\n- New Bill Amount: AWG 50.00\n- Bill Due Date: Dec 14, 2026" }, notify);
  eq([r.ok && r.status, m.t.utility_bills.length], ["wrong_account", 0], "another Elmar account is skipped");
  m = makeDb(accts(["1881500000"]));
  r = await handleInbound(m.db, webMail({ Subject: "Your WEB Aruba bill", TextBody: "Due Date:09-12-2026\nCurrent Charges:67.1" }), notify);
  eq([r.ok && r.status, m.t.utility_bills[0]?.needs_check], ["added", true], "a bill whose account cannot be read is added and marked to check");

  eq([normAccount("541324-1019191"), normAccount(" 18 81-5 "), normAccount(null)], ["5413241019191", "188 15".replace(" ", "") === "18815" ? "18815" : "", ""], "account numbers compare without dashes and spaces");
  // forged "From": only mail the company really signed becomes a bill
  const hdr = (tests: string) => ({ Headers: [{ Name: "X-Spam-Status", Value: "No" }, { Name: "X-Spam-Tests", Value: tests }] });
  eq([senderVerified({}, "strict"), senderVerified(hdr("SPF_PASS"), "strict"), senderVerified(hdr("DKIM_SIGNED,DKIM_VALID"), "strict"), senderVerified(hdr("DKIM_SIGNED,DKIM_VALID,DKIM_VALID_AU,SPF_PASS"), "strict")], [false, false, false, true], "strict needs the company's own valid signature");
  eq([senderVerified(hdr("DKIM_VALID"), "relaxed"), senderVerified(hdr("SPF_PASS"), "relaxed"), senderVerified({}, "off")], [true, false, true], "relaxed needs any valid signature; off needs none");
  eq([verifyMode(undefined), verifyMode("relaxed"), verifyMode("off"), verifyMode("whatever")], ["strict", "relaxed", "off", "strict"], "unset or unknown means strict");
  m = makeDb(seed());
  r = await handleInbound(m.db, webMail({ ...hdr("SPF_PASS") }), notify, "strict");
  eq([r.ok && r.status, m.t.utility_bills.length, m.t.bill_email_log[0]?.status], ["ignored_sender", 0, "ignored_sender"], "a forged bill (no valid signature) is logged and not added");
  m = makeDb(seed());
  r = await handleInbound(m.db, webMail({ ...hdr("DKIM_SIGNED,DKIM_VALID,DKIM_VALID_AU") }), notify, "strict");
  eq([r.ok && r.status, m.t.utility_bills.length], ["added", 1], "a properly signed bill is added");
  m = makeDb(seed());
  r = await handleInbound(m.db, { From: "Gmail Team <forwarding-noreply@google.com>", To: `bills-${TOKEN}@in.example.com`, Subject: "Gmail Forwarding Confirmation", TextBody: "Confirmation code: 482913321", Date: "2026-11-01" }, notify, "strict");
  eq(r.ok && r.status, "confirmation", "Gmail's code is still shown when the check is strict (it only displays a number)");

  // Gmail's own verdict (the Gmail script path)
  const GOOD = "Authentication-Results: mx.google.com; dkim=pass header.i=@elmar.aw header.s=sel header.b=abc; spf=pass smtp.mailfrom=elmar.aw";
  eq([gmailAuthPasses(GOOD, "strict", "noreply@elmar.aw"), gmailAuthPasses(GOOD, "strict", "noreply@mail.elmar.aw"), gmailAuthPasses(GOOD, "strict", "noreply@evil.com"), gmailAuthPasses(GOOD, "relaxed", "noreply@evil.com")], [true, true, false, true], "a valid signature must belong to the sender's own domain (strict)");
  eq([gmailAuthPasses("Authentication-Results: mx.google.com; dkim=fail header.i=@elmar.aw", "strict", "noreply@elmar.aw"), gmailAuthPasses("Authentication-Results: evil.example; dkim=pass header.i=@elmar.aw", "strict", "noreply@elmar.aw"), gmailAuthPasses("", "relaxed", "a@b.com")], [false, false, false], "a failed signature, a line not written by Gmail, or none is not trusted");
  // Elmar's real result: signed by its mail provider (Mimecast), but SPF and DMARC pass for elmar.aw
  const ELMAR = "Authentication-Results: mx.google.com; dkim=pass header.i=@dkim.mimecast.org header.s=201912 header.b=GX8Wzpcv; spf=pass (google.com: domain of noreply@elmar.aw designates 170.10.133.107 as permitted sender) smtp.mailfrom=noreply@elmar.aw; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=elmar.aw";
  eq([gmailAuthPasses(ELMAR, "strict", "noreply@elmar.aw"), gmailAuthPasses(ELMAR, "strict", "noreply@evil.com")], [true, false], "DMARC pass for the sender's domain is trusted, and for any other From address it is not");
  eq([gmailAuthPasses("Authentication-Results: mx.google.com; dkim=pass header.i=@dkim.mimecast.org header.b=x; spf=pass smtp.mailfrom=elmar.aw; dmarc=fail (p=NONE) header.from=elmar.aw", "strict", "noreply@elmar.aw"), gmailAuthPasses("Authentication-Results: mx.google.com; spf=pass; dmarc=pass (p=NONE) header.from=other.com", "strict", "noreply@elmar.aw")], [false, false], "a failed DMARC, or a pass for someone else's domain, is not trusted");
  m = makeDb(seed());
  r = await handleInbound(m.db, { From: "ELMAR <noreply@elmar.aw>", To: `bills-${TOKEN}@in.example.com`, Subject: "Your new ELMAR bill is ready", Date: "2026-10-21", MessageID: "e9", TextBody: "Account Number: 541324-1019191\n- New Bill Amount: AWG 116.17\n- Bill Due Date: Dec 14, 2026", Headers: [{ Name: "Authentication-Results", Value: ELMAR }] }, notify, "strict");
  eq([r.ok && r.status, m.t.utility_bills.length], ["added", 1], "Elmar's real email passes the strict check");
  m = makeDb(seed());
  r = await handleInbound(m.db, webMail({ Headers: [{ Name: "Authentication-Results", Value: "Authentication-Results: mx.google.com; dkim=pass header.i=@oci.webaruba.com header.s=s header.b=x" }] }), notify, "strict");
  eq([r.ok && r.status, m.t.utility_bills.length], ["added", 1], "a bill Gmail marked as signed by the company is added");
  m = makeDb(seed());
  r = await handleInbound(m.db, webMail({ Headers: [{ Name: "Authentication-Results", Value: "Authentication-Results: mx.google.com; dkim=none; spf=fail" }] }), notify, "strict");
  eq([r.ok && r.status, m.t.utility_bills.length], ["ignored_sender", 0], "an unsigned forgery that reached Gmail is not added");

  // a bill with no amount is kept, marked to check
  const noAmount = parseBillEmail({ from: "noreply@elmar.aw", subject: "Your new ELMAR bill is ready", date: "2026-10-21", text: "Bill Due Date: Dec 14, 2026" }) as ParsedBill;
  const row = billRow("u1", noAmount, "electricity", "Elmar");
  eq([row.amount, row.needs_check, row.amount_usd, row.paid_on], [0, true, 0, null], "no amount: saved as 0 and marked to check");
  const awg = billRow("u1", { ...noAmount, amount: 179, check: false }, "electricity", "Elmar");
  eq([awg.amount_usd, awg.currency], [100, "AWG"], "AWG converts at the peg");
  // Online orders: a forwarded Amazon email becomes an online receipt, marked "check it", once
  const AMAZON = "Order Confirmation\nOrder #123-4567890-1234567\nArriving Thursday, December 3\nPhone stand\nQuantity: 1\n$24.80\nOrder Total: $31.79";
  const amazonMail = (extra: Record<string, unknown> = {}) => ({ From: "Amazon.com <auto-confirm@amazon.com>", To: `bills-${TOKEN}@in.example.com`, Subject: "Your Amazon.com order", Date: "2026-11-22T14:00:00Z", MessageID: "a1", TextBody: AMAZON, ...extra });
  m = makeDb(seed());
  r = await handleInbound(m.db, amazonMail(), notify, "strict");
  const rc = m.t.grocery_receipts[0];
  eq([r.ok && r.status, m.t.grocery_receipts.length, rc?.store, rc?.online_site, rc?.total, rc?.currency, rc?.arrives_on, rc?.area, rc?.source, rc?.needs_check, rc?.order_ref], ["order_added", 1, "Amazon order", "amazon", 31.79, "USD", "2026-12-03", "shopping", "email", true, "123-4567890-1234567"], "an Amazon order is added as an online receipt to check, with no sender list and no signature needed");
  eq(rc?.paid_with, "credit", "a forwarded order is a credit card purchase unless the person chose otherwise");
  eq([m.t.grocery_items.length, m.t.grocery_items[0]?.name, m.t.grocery_items[0]?.receipt_id === rc?.id], [1, "Phone stand", true], "its items are saved with it");
  const md = makeDb({ bill_email_addresses: [{ user_id: "u1", token: TOKEN }], online_order_prefs: [{ user_id: "u1", paid_with: "debit" }] });
  await handleInbound(md.db, amazonMail({ MessageID: "d1" }), notify, "strict");
  eq(md.t.grocery_receipts[0]?.paid_with, "debit", "the default the person chose (debit) is used for a forwarded order");
  r = await handleInbound(m.db, amazonMail({ MessageID: "a2" }), notify, "strict");
  eq([r.ok && r.status, m.t.grocery_receipts.length], ["order_duplicate", 1], "the same order is not added twice");
  r = await handleInbound(m.db, amazonMail({ TextBody: "Your package was delivered", MessageID: "a3" }), notify, "strict");
  eq([r.ok && r.status, m.t.grocery_receipts.length], ["order_unreadable", 1], "an email without a total adds nothing");
  r = await handleInbound(m.db, amazonMail({ From: "Amazon <orders@amazon.com.evil.io>", MessageID: "a4", TextBody: AMAZON.replace("123-4567890-1234567", "999-4567890-1234567") }), notify, "strict");
  eq([r.ok && r.status, m.t.grocery_receipts.length], ["ignored_sender", 1], "a look-alike sender is not an order");

  m = makeDb(seed());
  r = await handleInbound(m.db, { ...amazonMail(), From: "Pat <pat@gmail.com>", TextBody: `FYI\n\nFrom: Amazon.com <auto-confirm@amazon.com>\nSent: Sunday\nSubject: Your order\n\n${AMAZON}` }, notify, "strict");
  eq([r.ok && r.status, m.t.grocery_receipts.length], ["order_added", 1], "an order forwarded without a Forwarded message line (Outlook, phone) is still read");

  // Forwarding order emails is Pro: on Free the email waits, and nothing is added
  m = makeDb(seed());
  const asked: unknown[] = [];
  r = await handleInbound(m.db, amazonMail({ MessageID: "p1" }), notify, "strict", async (_u, f) => { asked.push(f); return f === "orders_email"; });
  eq([r.ok && r.status, m.t.grocery_receipts.length, (m.t.bill_email_held ?? []).length, m.t.bill_email_log.map((l) => l.status), asked], ["needs_pro", 0, 1, ["needs_pro"], ["orders_email"]], "on Free a forwarded order waits for Pro and the order limit is the one asked");
  r = await handleInbound(m.db, amazonMail({ MessageID: "p2" }), notify, "strict", async () => false);
  eq([r.ok && r.status, m.t.grocery_receipts.length], ["order_added", 1], "with Pro the same email is added");

  // eBay sends everything from one address: only "Order confirmed" is read, the rest is dropped without a log line
  const EBAY = "Thanks for shopping! Your order is confirmed.\nEstimated delivery:\nSat, Sep 20 - Fri, Sep 26\nGarmin Fenix 7\nPrice: $425.00\nOrder number: 27-13567-16772\nOrder total: $425.00";
  const ebayMail = (extra: Record<string, unknown> = {}) => ({ From: "eBay <ebay@ebay.com>", To: `bills-${TOKEN}@in.example.com`, Subject: "Order confirmed: Garmin Fenix 7 (010-02540-00)", Date: "2026-11-22T14:00:00Z", MessageID: "e1", TextBody: EBAY, ...extra });
  m = makeDb(seed());
  r = await handleInbound(m.db, ebayMail({ Subject: "Intel NUC10i7FNH Mi...: Act now, intel", MessageID: "e0" }), notify, "strict");
  eq([r.ok && r.status, m.t.grocery_receipts.length, (m.t.bill_email_log ?? []).length], ["ignored_sender", 0, 0], "an eBay ad is dropped quietly, even if it contains an order total");
  r = await handleInbound(m.db, ebayMail(), notify, "strict");
  eq([r.ok && r.status, m.t.grocery_receipts.length], ["order_added", 1], "an eBay Order confirmed email is added");
  r = await handleInbound(m.db, ebayMail({ Subject: "Fwd: Order confirmed: Garmin", MessageID: "e2", TextBody: EBAY.replace("27-13567-16772", "27-99999-11111") }), notify, "strict");
  eq([r.ok && r.status, m.t.grocery_receipts.length], ["order_added", 2], "a forwarded Order confirmed email is also added");

  process.exit(failed ? 1 : 0);
})();
