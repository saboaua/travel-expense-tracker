import { clientRoom, endAfter, jobInvite, minutesBetween, validateClient, validateJob, visitMessage, whatsappLink } from "../src/lib/jobs/jobs";
import { TRADES, typeOf } from "../src/lib/jobs/trades";
let fail = 0;
const eq = (m: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.error(`FAIL ${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };

eq("a client needs a name", validateClient({ name: " ", phone: "", email: "", address: "", notes: "" }), "Enter the client's name.");
eq("a bad email is caught", validateClient({ name: "Maria", phone: "", email: "maria@", address: "", notes: "" })?.includes("email"), true);
eq("a short phone is caught", validateClient({ name: "Maria", phone: "123", email: "", address: "", notes: "" })?.includes("phone"), true);
eq("a client with a name and nothing else is fine", validateClient({ name: "Maria", phone: "", email: "", address: "", notes: "" }), null);
const job = { client_id: "c1", kind: "install", job_date: "2026-12-14", start_time: "08:30", end_time: "10:30", member_id: "", address: "", notes: "" };
eq("a good job passes", validateJob(job), null);
eq("a job needs a client", validateJob({ ...job, client_id: "" }), "Choose a client, or add a new one.");
eq("a job ends after it starts", validateJob({ ...job, end_time: "08:30" }), "The job has to end after it starts.");

eq("a length is added to the start", endAfter("08:30", 120), "10:30");
eq("a late job stops at the end of the day", endAfter("22:30", 240), "23:59");
eq("minutes between", minutesBetween("08:30", "10:00"), 90);

eq("the free plan has room for 3 more at 7 clients", clientRoom(7, false), { left: 3, full: false });
eq("ten clients is full", clientRoom(10, false), { left: 0, full: true });
eq("Business Pro is never full", clientRoom(500, true), { left: null, full: false });

const ics = jobInvite({ id: "j1", client_name: "Maria Croes", kind: "install", job_date: "2026-12-14", start_time: "08:30:00", end_time: "10:30:00", address: null, client_address: "Wayaca 12, Santa Cruz", notes: "2nd floor; bring ladder, thanks" }, { business: "Cool Breeze AC", typeLabel: "Install", timezone: "America/Aruba", now: new Date("2026-12-11T20:00:00Z") });
eq("the invite starts in the business time zone", ics.includes("DTSTART;TZID=America/Aruba:20261214T083000\r\n"), true);
eq("the invite ends when the job ends", ics.includes("DTEND;TZID=America/Aruba:20261214T103000\r\n"), true);
eq("the invite has the place", ics.includes("LOCATION:Wayaca 12\\, Santa Cruz\r\n"), true);
eq("commas and semicolons in notes are escaped", ics.includes("DESCRIPTION:2nd floor\\; bring ladder\\, thanks\r\n"), true);
eq("lines end with CRLF and the file is closed", ics.endsWith("END:VCALENDAR\r\n") && !/[^\r]\n/.test(ics), true);
eq("it has a reminder an hour before", ics.includes("TRIGGER:-PT1H"), true);

eq("the message names the client's first name and the time", visitMessage({ client_name: "Maria Croes", job_date: "2026-12-14", start_time: "08:30:00", end_time: "10:30:00", address: null, client_address: "Wayaca 12" }, { business: "Cool Breeze AC", typeLabel: "Install", dateText: "Mon 14 Dec" }), "Hello Maria, this is Cool Breeze AC. Your install is booked for Mon 14 Dec at 08:30 at Wayaca 12. Reply here if you need to change it.");
eq("a WhatsApp link keeps digits only", whatsappLink("+297 555-0101", "Hi there"), "https://wa.me/2975550101?text=Hi%20there");

eq("every trade has job types", TRADES.every((t) => t.types.length >= 3), true);
eq("a trade's types are unique", TRADES.every((t) => new Set(t.types.map((x) => x.id)).size === t.types.length), true);
eq("a known type is found", typeOf("ac", "service").label, "AC cleaning");
eq("an unknown type still reads", typeOf("ac", "pumpout").label, "Pumpout");

if (fail) process.exit(1);
console.log("jobs logic ok");
