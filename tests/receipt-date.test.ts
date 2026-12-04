import { ambiguousReadings, readPrintedDate, resolveReceiptDate } from "../src/lib/receipt-date";
import { buildPrompt } from "../src/lib/ocr-ai";
import { parseReceiptText } from "../src/lib/ocr";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};
const T = "2026-12-04";

// the receipt from the photo: printed 12/4/2026 at 5:29 PM in Aruba, scanned the same evening
eq(resolveReceiptDate("12/4/2026", "2026-04-12", "AWG", T), "2026-12-04", "12/4/2026 in Aruba on 4 December is 4 December, not 12 April");
eq(resolveReceiptDate("12/4/2026", null, "AWG", T), "2026-12-04", "the printed date alone is enough");
eq(resolveReceiptDate("12/4/2026 5:29:16 PM", "2026-04-12", "AWG", T), "2026-12-04", "a time after the date does not matter");
// a day-first country keeps its own reading when it is recent
eq(resolveReceiptDate("03/12/2026", "2026-12-03", "AWG", T), "2026-12-03", "03/12/2026 on 4 December is 3 December (day first)");
eq(resolveReceiptDate("02/12/2026", null, "EUR", "2026-12-05"), "2026-12-02", "day first stays when both readings are not recent");
// a month-first country keeps its own reading when it is recent
eq(resolveReceiptDate("12/03/2026", null, "USD", T), "2026-12-03", "12/03/2026 in the US is 3 December");
eq(resolveReceiptDate("04/05/2026", null, "USD", "2026-04-06"), "2026-04-05", "month first, scanned the next day");
eq(resolveReceiptDate("04/05/2026", null, "AWG", "2026-05-06"), "2026-05-04", "day first, scanned two days after 4 May");
// an older receipt keeps the country's reading
eq(resolveReceiptDate("05/04/2026", null, "AWG", "2026-12-04"), "2026-04-05", "an old receipt: the country's reading");
eq(resolveReceiptDate("05/04/2026", null, "USD", "2026-12-04"), "2026-05-04", "an old receipt in the US: month first");
// not possible readings
eq(resolveReceiptDate("12/4/2026", null, "AWG", "2026-04-20"), "2026-04-12", "12 April is the only reading that is not in the future");
eq(resolveReceiptDate("25/11/2026", null, "USD", T), "2026-11-25", "a day over 12 decides it");
eq(resolveReceiptDate("11/25/2026", null, "AWG", T), "2026-11-25", "a month over 12 decides it");
eq(resolveReceiptDate("04/04/2026", null, "AWG", "2026-04-10"), "2026-04-04", "same numbers either way");
// other ways to print a date
eq(resolveReceiptDate("04.12.2026", null, "USD", T), "2026-12-04", "dots are day first, even in a month-first country");
eq(resolveReceiptDate("04-12-26", null, "AWG", T), "2026-12-04", "two digit year");
eq(resolveReceiptDate("2026/12/04", null, "AWG", T), "2026-12-04", "year first");
eq(resolveReceiptDate("2569-12-04", null, "THB", T), "2026-12-04", "Buddhist year");
eq(resolveReceiptDate("4 Dec 2026", "2026-12-04", "AWG", T), "2026-12-04", "a month name uses the AI's date");
eq(resolveReceiptDate("garbage", "2026-12-03", "AWG", T), "2026-12-03", "unreadable text falls back to the AI's date");
eq(resolveReceiptDate(null, "2027-01-01", "AWG", T), null, "a future date from the AI is refused");
eq(resolveReceiptDate(null, null, null, T), null, "nothing printed, nothing read");
eq(readPrintedDate("DATE\\TIME: 12/4/2026 5:29:16 PM", false, new Date("2026-12-04T12:00:00Z")), ["2026-12-04", "2026-04-12"], "the receipt line: both readings, the recent one first");
eq(ambiguousReadings(2026, 5, 5, false, new Date("2026-12-04T12:00:00Z")), ["2026-05-05"], "the same day and month has one reading");

// the on-device reader uses the same rule
const text = "FOLIRA Supermarket\nWeststraat 77\nINVOICE # 817071\nDATE\\TIME: 12/4/2026 5:29:16 PM\nTOTAL F 61.31";
eq(parseReceiptText(text, { currency: "AWG" }, new Date("2026-12-04T21:00:00Z")).date, "2026-12-04", "basic OCR: the same receipt reads as 4 December");

// the AI is told to copy the date and not to swap it
const prompt = buildPrompt({ currency: "AWG" }, T);
eq([/"date_text"/.test(prompt), /do not swap the numbers/.test(prompt), /assume day first/.test(prompt)], [true, true, false], "the prompt asks for the date as printed");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
