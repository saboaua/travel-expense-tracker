import { SUGGESTED, answersPayload, fieldRow, fieldsFor, fitSize, isAnswered, missingSuggested, parseOptions, photoPath, reportLines, validateField, validateForm, valuesFromAnswers, type JobField } from "../src/lib/jobs/fields";
import { TRADES } from "../src/lib/jobs/trades";
import { jobsMessage } from "../src/lib/jobs/jobs";
let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const f = (id: string, label: string, field_type: JobField["field_type"], o: Partial<JobField> = {}): JobField => ({ id, org_id: "o", kind: null, label, field_type, options: [], required: false, sort: 0, ...o });

const fields = [f("c", "Photo", "photo", { kind: "service", sort: 3 }), f("a", "pH", "number", { required: true, kind: "service", sort: 1 }), f("b", "Gas", "text", { kind: "install", sort: 2 }), f("d", "Notes", "text", { sort: 0 })];
eq("fields for a job type, in order", fieldsFor(fields, "service").map((x) => x.id), ["d", "a", "c"]);
eq("another type gets its own and the shared ones", fieldsFor(fields, "install").map((x) => x.id), ["d", "b"]);

eq("answered or not", [isAnswered(0), isAnswered(false), isAnswered(""), isAnswered(null), isAnswered([]), isAnswered(["x"]), isAnswered("a")], [true, true, false, false, false, true, true]);
eq("options are trimmed, unique and limited", [parseOptions("Clear, Cloudy,\nGreen, clear , Cloudy"), parseOptions("a,".repeat(30)).length], [["Clear", "Cloudy", "Green", "clear"], 1]);

const inp = { label: "pH", field_type: "number" as const, options: "", required: true, kind: "" };
eq("field checks", [validateField(inp), validateField({ ...inp, label: " " })?.includes("name"), validateField({ ...inp, label: "x".repeat(81) })?.includes("80"), validateField({ ...inp, field_type: "choice", options: "Only one" })?.includes("two"), validateField({ ...inp, field_type: "choice", options: "A, B" })], [null, true, true, true, null]);
eq("field row for the database", [fieldRow({ ...inp, field_type: "choice", options: "A, B", kind: "service" }), fieldRow({ ...inp, options: "A, B" })],
  [{ label: "pH", field_type: "choice", options: ["A", "B"], required: true, kind: "service" }, { label: "pH", field_type: "number", options: [], required: true, kind: null }]);

const mine = fieldsFor(fields, "service");
eq("required field missing", validateForm(mine, {}), "pH is needed.");
eq("a number has to be a number", validateForm(mine, { a: "abc" }), "pH has to be a number.");
eq("a comma decimal is fine, zero counts", [validateForm(mine, { a: "7,4" }), validateForm(mine, { a: 0 })], [null, null]);
eq("payload keeps label and type, numbers as numbers, skips the empty", answersPayload(mine, { a: "7,4", d: "", c: ["o/j/x.jpg"] }), { a: { l: "pH", t: "number", v: 7.4 }, c: { l: "Photo", t: "photo", v: ["o/j/x.jpg"] } });
eq("yes and no both count as answers", answersPayload([f("y", "Filter cleaned", "yesno")], { y: false }), { y: { l: "Filter cleaned", t: "yesno", v: false } });
eq("values back from answers", valuesFromAnswers({ a: { l: "pH", t: "number", v: 7.4 } }), { a: 7.4 });
eq("no answers, no values", [valuesFromAnswers(null), valuesFromAnswers(undefined)], [{}, {}]);
eq("report lines in words", reportLines({ a: { l: "pH", t: "number", v: 7.4 }, y: { l: "Filter cleaned", t: "yesno", v: false }, p: { l: "Photos", t: "photo", v: ["x", "y"] }, e: { l: "Empty", t: "text", v: "" } }).map((l) => [l.label, l.text, l.photos.length]), [["pH", "7.4", 0], ["Filter cleaned", "No", 0], ["Photos", "2 photos", 2]]);

for (const t of TRADES) {
  const s = SUGGESTED[t.id];
  eq(`${t.id} has suggested fields that pass the checks`, !!s && s.length > 0 && s.every((x) => validateField({ label: x.label, field_type: x.field_type, options: (x.options ?? []).join(","), required: !!x.required, kind: "" }) === null), true);
}
eq("pool readings are there and required", SUGGESTED.pool.filter((x) => x.required).map((x) => x.label), ["Free chlorine (ppm)", "pH"]);
eq("suggestions skip what is already there", missingSuggested("pool", [f("1", "ph", "number")]).some((x) => x.label === "pH"), false);
eq("no trade, no suggestions", missingSuggested(null, []), []);

eq("photo path", photoPath("org", "job", "abc"), "org/job/abc.jpg");
eq("photo size", [fitSize(4000, 3000), fitSize(3000, 4000), fitSize(800, 600), fitSize(1, 5000)], [{ w: 1280, h: 960 }, { w: 960, h: 1280 }, { w: 800, h: 600 }, { w: 1, h: 1280 }]);
eq("words for the new errors", [jobsMessage("field_required"), jobsMessage("job_cancelled")], ["Fill in the fields marked required.", "This job was cancelled."]);

if (fail) process.exit(1);
console.log("jobs fields ok");
